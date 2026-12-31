-- The only single-member direct room is the creator's own notebook.
-- The existing direct-pair unique index also makes this one per person.
alter table public.fmg_chat_rooms drop constraint fmg_chat_rooms_check,
 add constraint fmg_chat_rooms_check check (
   (kind='board' and cardinality(members)=0 and btrim(title)<>'')
   or (creator is not null and creator=any(members) and (
     (kind='direct' and ((cardinality(members)=1 and members[1]=creator)
                       or (cardinality(members)=2 and members[1]<members[2])))
     or (kind='group' and cardinality(members)>=3 and btrim(title)<>'')
   ))
 );
