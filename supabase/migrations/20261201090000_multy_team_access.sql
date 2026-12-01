-- Allow same-firm members to see each other's display names and let firm admins
-- change another member's role through a guarded, audited database function.
begin;

drop policy if exists profiles_read_firm_members on public.profiles;
create policy profiles_read_firm_members on public.profiles for select to authenticated
using (
  id = (select auth.uid())
  or exists (
    select 1
    from public.firm_members target_member
    where target_member.user_id = profiles.id
      and public.is_firm_member(target_member.firm_id)
  )
);

revoke insert, update, delete on public.firm_members from anon, authenticated;
grant select on public.firm_members to authenticated;

create or replace function public.change_firm_member_role(
  p_firm_id uuid,
  p_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  caller_id uuid := auth.uid();
  previous_role text;
  admin_count integer;
begin
  if p_role is null or p_role not in ('firm_admin', 'accountant', 'read_only') then
    raise exception 'Unsupported firm role' using errcode = '22023';
  end if;

  if caller_id is null or not exists (
    select 1 from public.firm_members m
    where m.firm_id = p_firm_id and m.user_id = caller_id and m.role = 'firm_admin'
  ) then
    raise exception 'Firm administrator role required' using errcode = '42501';
  end if;

  -- Serialize role changes within the firm, then recheck authority so concurrent
  -- changes cannot use a role that was revoked while waiting for this lock.
  perform 1 from public.firms f where f.id = p_firm_id for update;
  if not found then
    raise exception 'Firm not found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.firm_members m
    where m.firm_id = p_firm_id and m.user_id = caller_id and m.role = 'firm_admin'
  ) then
    raise exception 'Firm administrator role required' using errcode = '42501';
  end if;

  if p_user_id = caller_id then
    raise exception 'Administrators cannot change their own role' using errcode = '42501';
  end if;

  select m.role into previous_role
  from public.firm_members m
  where m.firm_id = p_firm_id and m.user_id = p_user_id
  for update;
  if previous_role is null then
    raise exception 'Firm member not found' using errcode = 'P0002';
  end if;
  if previous_role = p_role then
    return;
  end if;

  if previous_role = 'firm_admin' and p_role <> 'firm_admin' then
    select count(*) into admin_count from public.firm_members m
    where m.firm_id = p_firm_id and m.role = 'firm_admin';
    if admin_count <= 1 then
      raise exception 'A firm must keep at least one administrator' using errcode = '23514';
    end if;
  end if;

  update public.firm_members
  set role = p_role
  where firm_id = p_firm_id and user_id = p_user_id;

  insert into public.audit_logs (actor_user_id, firm_id, action, entity_type, entity_id, details)
  values (
    caller_id, p_firm_id, 'firm_member.role_changed', 'firm_member', p_user_id::text,
    jsonb_build_object('from_role', previous_role, 'to_role', p_role)
  );
end;
$function$;

revoke all on function public.change_firm_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.change_firm_member_role(uuid, uuid, text) to authenticated;

create or replace function public.add_invited_firm_member(
  p_firm_id uuid,
  p_user_id uuid,
  p_role text,
  p_invited_by uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_role is null or p_role not in ('firm_admin', 'accountant', 'read_only') then
    raise exception 'Unsupported firm role' using errcode = '22023';
  end if;

  perform 1 from public.firms f where f.id = p_firm_id for update;
  if not found then
    raise exception 'Firm not found' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.firm_members m
    where m.firm_id = p_firm_id and m.user_id = p_invited_by and m.role = 'firm_admin'
  ) then
    raise exception 'Firm administrator role required' using errcode = '42501';
  end if;
  if p_user_id = p_invited_by then
    raise exception 'An administrator cannot invite themselves' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'Invited account not found' using errcode = 'P0002';
  end if;

  insert into public.firm_members (firm_id, user_id, role)
  values (p_firm_id, p_user_id, p_role);

  insert into public.audit_logs (actor_user_id, firm_id, action, entity_type, entity_id, details)
  values (
    p_invited_by, p_firm_id, 'firm_member.invited', 'firm_member', p_user_id::text,
    jsonb_build_object('role', p_role)
  );
end;
$function$;

revoke all on function public.add_invited_firm_member(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.add_invited_firm_member(uuid, uuid, text, uuid) to service_role;

commit;
