// Offline PostgreSQL regression tests. Install @electric-sql/pglite in a
// scratch folder, add its node_modules to NODE_PATH and run with node --test.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");

test("D2C numbering, order conversion, access and cart recovery", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const query = async (sql, args) => (await db.query(sql, args)).rows;
  const scalar = async (sql, args) => Object.values((await query(sql, args))[0])[0];
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table storefront_profiles(id uuid primary key);
    create table storefront_discount_codes(code text primary key, order_id text, redeemed_at timestamptz);
    create table contest_entries(code text primary key, order_number bigint, code_redeemed_at timestamptz);
    create table orders(
      id uuid primary key default gen_random_uuid(),
      number bigint generated always as identity unique,
      channel text, source text default 'storefront', store text, payment_status text default 'unpaid',
      status text default 'new', payment_terms text, profile_id uuid, business_name text, contact_name text,
      email text, phone text, ship_to jsonb, bill_to jsonb, payment_intent_id text, subtotal numeric,
      shipping numeric, tax numeric, packaging numeric, gift_mailer boolean, discount numeric, discounts jsonb,
      total numeric, items jsonb, note text, created_at timestamptz default now(), recovery_emailed_at timestamptz,
      archived_at timestamptz, cancelled_at timestamptz
    );
    grant all on all tables in schema public to service_role;
    insert into orders(channel,store,payment_terms) values ('wholesale','ni','net 30');
    insert into orders(channel,store,status,created_at,note) values
      ('d2c','ni','new',now()-interval '2 hours',null),
      ('d2c','ni','cancelled',now()-interval '2 hours',null),
      ('d2c','sassy','new',now()-interval '2 hours','checkout QA test');
  `);
  await db.exec(fs.readFileSync(path.join(__dirname,"../supabase/migrations/20270101160000_retail_checkouts.sql"),"utf8"));
  for (const role of ["anon","authenticated"]) {
    await db.exec("set role " + role);
    for (const name of ["storefront_checkouts","storefront_abandoned_carts"]) {
      await assert.rejects(query("select * from " + name), /permission denied/);
    }
    await assert.rejects(query("select claim_cart_reminder('ni','{}')"), /permission denied/);
    await assert.rejects(query("select confirm_storefront_checkout(null,null,null,null,null,null,null)"), /permission denied/);
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  const eligible = () => scalar("select count(*)::int from storefront_abandoned_carts");
  const last = () => scalar("select max(number)::int from orders");
  assert.equal(await eligible(),1);
  assert.equal(await last(),4);
  const start = (name, store, state="open", age=2, test=false, total=15) => scalar(`
    insert into storefront_checkouts(store,state,created_at,is_test,stripe_session_id,subtotal,shipping,total,items,email)
    values ($1,$2,now() - $3::int * interval '1 hour',$4,$5,$6,0,$6,'[]','buyer@example.invalid')
    returning id`,[store,state,age,test,"cs_live_"+name,total]);
  const pay = (id,brand,name,cents=1625,tax=125,pi="pi_fixture") =>
    scalar("select confirm_storefront_checkout($1,$2,$3,$4,$5,$6,$7)",
      [id,brand,"cs_live_"+name,pi,cents,tax,JSON.stringify({email:"Buyer@example.invalid",ship_to:{state:"MN"}})]);
  const current = await start("fresh","ni","open",0);
  const pending = await start("wait","ni","pending");
  const cancelled = await start("cancel","ni","cancelled");
  const testCart = await start("test","ni","open",2,true);
  await start("failed","ni","failed");
  assert.equal(await eligible(),1);
  const expired = await start("expired","ni","expired");
  const other = await start("sassy","sassy");
  assert.equal(await eligible(),3);
  const claim = (brand,id) => scalar("select claim_cart_reminder($1,array[$2::uuid])",[brand,id]);
  assert.equal(await claim("ni",other),false);
  assert.equal(await claim("ni",pending),false);
  assert.equal(await claim("ni",expired),true);
  assert.equal(await claim("ni",expired),false);
  await assert.rejects(pay(pending,"sassy","wait"));
  await assert.rejects(pay(pending,"ni","fresh"));
  await assert.rejects(pay(pending,"ni","wait",1626));
  await assert.rejects(pay(pending,"ni","wait",1625,125,null));
  await assert.rejects(pay(expired,"ni","expired"));
  await assert.rejects(pay(cancelled,"ni","cancel"));
  await assert.rejects(pay(testCart,"ni","test"));
  assert.equal(await last(),4);

  const attempts = await Promise.all([pay(pending,"ni","wait"),pay(pending,"ni","wait")]);
  const paid = attempts.find(Boolean).order;
  assert.equal(attempts.filter(Boolean).length,1);
  assert.equal(paid.number,5);
  assert.equal(paid.payment_status,"paid");
  assert.equal(paid.tax,1.25);
  assert.equal(paid.total,16.25);
  assert.equal(paid.ship_to.state,"MN");
  assert.equal(await eligible(),2); // same buyer at Sassy stays eligible
  assert.equal(await scalar("select order_id from storefront_checkouts where id=$1",[pending]),paid.id);
  assert.equal(await scalar("select order_id from storefront_checkouts where id=$1",[current]),null);

  await db.exec(`insert into storefront_discount_codes values ('one',null,now());
    insert into contest_entries values ('contest',null,now());
    update storefront_checkouts set gift_mailer=true,unique_code='one',contest_code='contest' where store='sassy';`);
  const second = (await pay(other,"sassy","sassy",1625,125,"pi_second")).order;
  assert.equal(second.number,6);
  assert.equal(second.gift_mailer,true);
  assert.equal(await scalar("select order_id from storefront_discount_codes"),"6");
  assert.equal(await scalar("select order_number::int from contest_entries"),6);
  assert.equal(await eligible(),1);
  const free = await start("free","ni","open",0,false,0);
  assert.equal((await pay(free,"ni","free",0,0,null)).order.number,7);
  assert.equal(await scalar("select number::int from orders where channel='wholesale' and payment_terms='net 30'"),1);
  assert.equal(await scalar("insert into orders(channel,store) values ('wholesale','sassy') returning number::int"),8);
});
