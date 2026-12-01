-- Persist manual company expenses with tenant isolation and a redacted audit trail.
begin;

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  supplier text not null check (char_length(trim(supplier)) between 2 and 180),
  description text not null check (char_length(trim(description)) between 1 and 240),
  amount numeric(14,2) not null check (amount > 0 and amount < 1000000000),
  currency text not null default 'MAD' check (currency = 'MAD'),
  category text not null default 'Divers'
    check (char_length(trim(category)) between 1 and 80),
  spent_on date not null default current_date,
  status text not null default 'review' check (status in ('paid', 'pending', 'review')),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index expenses_company_spent_on_idx
  on public.expenses(company_id, spent_on desc, id);

create or replace function public.audit_expense_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $expense_audit$
declare
  target_company_id uuid;
  target_firm_id uuid;
  target_actor uuid := auth.uid();
  target_action text;
  target_id uuid;
begin
  if tg_op = 'DELETE' then
    target_company_id := old.company_id;
    target_actor := coalesce(target_actor, old.created_by);
    target_id := old.id;
    target_action := 'expense.deleted';
  else
    target_company_id := new.company_id;
    target_actor := coalesce(target_actor, new.created_by);
    target_id := new.id;
    target_action := case when tg_op = 'INSERT' then 'expense.created' else 'expense.updated' end;
  end if;

  select c.firm_id into target_firm_id
    from public.companies c where c.id = target_company_id;
  insert into public.audit_logs(actor_user_id, firm_id, company_id, action, entity_type, entity_id, details)
    values (target_actor, target_firm_id, target_company_id, target_action, 'expense', target_id::text,
      jsonb_build_object('currency', 'MAD'));

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$expense_audit$;

create trigger expenses_audit_change
after insert or update or delete on public.expenses
for each row execute function public.audit_expense_change();

alter table public.expenses enable row level security;
revoke all on public.expenses from anon, authenticated;
grant select, delete on public.expenses to authenticated;
grant insert (company_id, supplier, description, amount, currency, category, spent_on, status)
  on public.expenses to authenticated;
grant update (supplier, description, amount, currency, category, spent_on, status, updated_at)
  on public.expenses to authenticated;

create policy expenses_read_member_firm on public.expenses for select to authenticated
using (exists (
  select 1 from public.companies c
  where c.id = expenses.company_id and public.is_firm_member(c.firm_id)
));

create policy expenses_insert_editor on public.expenses for insert to authenticated
with check (
  created_by = (select auth.uid())
  and exists (
    select 1 from public.companies c join public.firm_members m on m.firm_id = c.firm_id
    where c.id = expenses.company_id
      and m.user_id = (select auth.uid())
      and m.role in ('firm_admin', 'accountant')
  )
);

create policy expenses_update_editor on public.expenses for update to authenticated
using (exists (
  select 1 from public.companies c join public.firm_members m on m.firm_id = c.firm_id
  where c.id = expenses.company_id and m.user_id = (select auth.uid())
    and m.role in ('firm_admin', 'accountant')
))
with check (exists (
  select 1 from public.companies c join public.firm_members m on m.firm_id = c.firm_id
  where c.id = expenses.company_id and m.user_id = (select auth.uid())
    and m.role in ('firm_admin', 'accountant')
));

create policy expenses_delete_admin on public.expenses for delete to authenticated
using (exists (
  select 1 from public.companies c join public.firm_members m on m.firm_id = c.firm_id
  where c.id = expenses.company_id and m.user_id = (select auth.uid())
    and m.role = 'firm_admin'
));

commit;
