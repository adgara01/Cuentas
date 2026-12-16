-- Widget de iPhone (app de Claude): resumen del Dashboard del periodo de nómina actual.
-- La clave del widget va en la cabecera x-widget-token. Solo se guarda su huella (sha256).
-- Ejecutar en Supabase → SQL Editor. Al final enseña la clave UNA vez: cópiala al formulario de Claude.

create table if not exists public.cuentas_widget (
  user_id uuid primary key,
  token_hash text not null,
  created timestamptz not null default now()
);
alter table public.cuentas_widget enable row level security;
revoke all on public.cuentas_widget from anon, authenticated;

create or replace function public.cuentas_widget_resumen()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  tok text; uid uuid; d jsonb; pd int; hoy date; ps date; pe date;
begin
  tok := nullif(current_setting('request.headers', true), '')::json->>'x-widget-token';
  if tok is null or length(tok) < 20 then raise exception 'Falta la clave del widget' using errcode = '28000'; end if;
  select w.user_id into uid from cuentas_widget w where w.token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex');
  if uid is null then raise exception 'Clave del widget no válida' using errcode = '28000'; end if;
  select c.data into d from cuentas_data c where c.user_id = uid;
  if d is null then raise exception 'Sin datos'; end if;

  pd := coalesce(nullif(d->>'paydayDay','')::int, 1);
  hoy := (now() at time zone 'Europe/Madrid')::date;
  ps := (date_trunc('month', hoy) + (pd-1) * interval '1 day')::date;
  if ps > hoy then ps := (date_trunc('month', hoy) - interval '1 month' + (pd-1) * interval '1 day')::date; end if;
  pe := (date_trunc('month', ps) + interval '1 month' + (pd-2) * interval '1 day')::date;

  return (
    with tx as (
      select t->>'type' tipo, coalesce(t->>'category','') cat, (t->>'amount')::numeric amt, (t->>'date')::date dia
      from jsonb_array_elements(coalesce(d->'transactions','[]'::jsonb)) t
      where (t->>'date')::date between ps and pe and t->>'type' in ('Gasto','Ingreso')
    )
    select jsonb_build_object(
      'at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'mes', to_char(ps, 'YYYY-MM'), 'desde', ps, 'hasta', pe, 'hoy', hoy,
      'dias', (select jsonb_agg(jsonb_build_array(
                 extract(day from g)::int,
                 round(coalesce((select sum(amt) from tx where dia = g and tipo='Gasto'),0), 2),
                 round(coalesce((select sum(amt) from tx where dia = g and tipo='Ingreso'),0), 2)) order by g)
               from generate_series(ps, pe, interval '1 day') g),
      'gastos', coalesce((select jsonb_agg(jsonb_build_array(cat, v) order by v desc) from
                 (select cat, round(sum(amt),2) v from tx where tipo='Gasto' group by cat order by v desc limit 6) x), '[]'::jsonb),
      'ingresos', coalesce((select jsonb_agg(jsonb_build_array(cat, v) order by v desc) from
                 (select cat, round(sum(amt),2) v from tx where tipo='Ingreso' group by cat order by v desc limit 4) x), '[]'::jsonb),
      'totIn', round(coalesce((select sum(amt) from tx where tipo='Ingreso'),0), 2),
      'totOut', round(coalesce((select sum(amt) from tx where tipo='Gasto'),0), 2)
    )
  );
end $$;

revoke all on function public.cuentas_widget_resumen() from public;
grant execute on function public.cuentas_widget_resumen() to anon, authenticated;

-- Clave nueva (sustituye a la anterior si la hubiera). Cópiala ahora: no se vuelve a ver.
with u as (
  select c.user_id from cuentas_data c
  where exists (select 1 from jsonb_array_elements(c.data->'accounts') a where a->>'id'='ticket')
), k as (
  select 'cw_' || replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','') as clave
), ins as (
  insert into cuentas_widget(user_id, token_hash)
  select u.user_id, encode(sha256(convert_to(k.clave,'UTF8')),'hex') from u, k
  on conflict (user_id) do update set token_hash = excluded.token_hash, created = now()
  returning user_id
)
select k.clave as clave_del_widget, (select count(*) from ins) as usuarios from k;
