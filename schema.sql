-- Run once in Supabase > SQL Editor. Every row is owned by auth.uid(); RLS enforces it.
create table customers(id bigint generated always as identity primary key, owner uuid not null default auth.uid() references auth.users on delete cascade,
 name text not null check(length(trim(name)) between 1 and 80), mobile text not null check(mobile ~ '^[0-9]{10}$'), address text, email text,
 prev_balance numeric(12,2) not null default 0 check(prev_balance>=0), active boolean not null default true, created date not null default current_date);
create table products(id bigint generated always as identity primary key, owner uuid not null default auth.uid() references auth.users on delete cascade,
 name text not null check(length(trim(name))>0), category text, brand text, buy numeric(12,2) not null default 0, price numeric(12,2) not null check(price>=0),
 qty numeric not null default 0 check(qty>=0), min_qty numeric not null default 0, expiry date, supplier text);
create table ledger(id bigint generated always as identity primary key, owner uuid not null default auth.uid() references auth.users on delete cascade,
 customer_id bigint not null references customers on delete restrict, kind text not null check(kind in('credit','payment')), amount numeric(12,2) not null check(amount>0),
 product_id bigint references products on delete restrict, qty numeric, mode text check(mode in('Cash','UPI','Bank Transfer')), note text, day date not null default current_date);
create index on ledger(customer_id); create index on ledger(owner,day);
alter table customers enable row level security; alter table products enable row level security; alter table ledger enable row level security;
create policy own on customers for all to authenticated using(owner=auth.uid()) with check(owner=auth.uid());
create policy own on products  for all to authenticated using(owner=auth.uid()) with check(owner=auth.uid());
create policy own_read on ledger for select to authenticated using(owner=auth.uid());   -- no insert/update/delete: ledger is append-only via functions
revoke all on customers, products, ledger from anon; revoke insert, update, delete on ledger from authenticated;
create view customer_balances with(security_invoker=true) as
 select c.*, c.prev_balance+coalesce(sum(case l.kind when 'credit' then l.amount else -l.amount end),0) as bal,
 max(l.day) filter(where l.kind='credit') as last_credit, coalesce(bool_or(l.kind='payment'),false) as has_paid
 from customers c left join ledger l on l.customer_id=c.id group by c.id;
create view shop_totals with(security_invoker=true) as
 select coalesce(sum(amount) filter(where kind='credit'),0) credit, coalesce(sum(amount) filter(where kind='payment'),0) paid from ledger;
revoke all on customer_balances, shop_totals from anon; grant select on customer_balances, shop_totals to authenticated;

create function add_credit(p_customer bigint,p_product bigint,p_qty numeric,p_amount numeric,p_note text,p_day date) returns void
language plpgsql security definer set search_path=public as $$
declare v_amt numeric; v_price numeric;
begin
 if auth.uid() is null then raise exception 'Not logged in'; end if;
 if not exists(select 1 from customers where id=p_customer and owner=auth.uid() and active) then raise exception 'Unknown or inactive customer'; end if;
 if p_product is not null then
  if coalesce(p_qty,0)<=0 then raise exception 'Quantity required'; end if;
  update products set qty=qty-p_qty where id=p_product and owner=auth.uid() and qty>=p_qty returning price into v_price;
  if not found then raise exception 'Insufficient stock - entry rejected'; end if;
  v_amt:=coalesce(p_amount,round(v_price*p_qty,2));
 else v_amt:=p_amount; end if;
 if v_amt is null or v_amt<=0 then raise exception 'Invalid amount'; end if;
 insert into ledger(owner,customer_id,kind,amount,product_id,qty,note,day) values(auth.uid(),p_customer,'credit',v_amt,p_product,p_qty,left(p_note,200),coalesce(p_day,current_date));
end $$;
create function add_payment(p_customer bigint,p_amount numeric,p_mode text,p_note text,p_day date) returns void
language plpgsql security definer set search_path=public as $$
declare v_bal numeric;
begin
 if auth.uid() is null then raise exception 'Not logged in'; end if;
 select c.prev_balance+coalesce((select sum(case kind when 'credit' then amount else -amount end) from ledger where customer_id=c.id),0) into v_bal from customers c where c.id=p_customer and c.owner=auth.uid();
 if v_bal is null then raise exception 'Unknown customer'; end if;
 if p_amount is null or p_amount<=0 or p_amount>v_bal then raise exception 'Payment must be between 0 and the outstanding balance (%)',v_bal; end if;
 insert into ledger(owner,customer_id,kind,amount,mode,note,day) values(auth.uid(),p_customer,'payment',p_amount,p_mode,left(p_note,200),coalesce(p_day,current_date));
end $$;
create function stock_in(p_id bigint,p_qty numeric) returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or p_qty is null or p_qty<=0 then raise exception 'Invalid'; end if;
 update products set qty=qty+p_qty where id=p_id and owner=auth.uid(); if not found then raise exception 'Unknown product'; end if;
end $$;
revoke execute on function add_credit,add_payment,stock_in from public, anon; grant execute on function add_credit,add_payment,stock_in to authenticated;
