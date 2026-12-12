-- The D2C customer list, with the brands each shopper has bought.
--
-- d2c_customer_summary has no brand: every storefront order lands on the same
-- few Fishbowl customers. Brand comes from the line items, which
-- d2c_customer_brand_activity already works out per person. This view puts the
-- two together so the Customers page can scope the D2C list (and so a send from
-- it) to one brand's buyers, the way the wholesale list already does with its
-- own brands_purchased column.
--
-- brands_purchased is 'NI', 'Sassy' or 'NI, Sassy'; null when none of the
-- shopper's orders had a product with a brand.
--
-- Read only when a brand is picked; with "All" the page still reads
-- d2c_customer_summary. Staff only: the view runs with its owner's rights, so
-- the row filter is what keeps signed-in shoppers out.

create or replace view public.d2c_customer_summary_brands
with (security_invoker = off) as
select
  s.*,
  b.brands_purchased
from public.d2c_customer_summary s
left join (
  select person_key, string_agg(brand, ', ' order by brand) as brands_purchased
  from public.d2c_customer_brand_activity
  group by person_key
) b on b.person_key = s.person_key
where auth_is_internal();

grant select on public.d2c_customer_summary_brands to authenticated;
