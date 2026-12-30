-- Ligação CRM Vendas → Imoview (30/12/2026)
alter table public.crm_vendas_imoveis add column if not exists imoview jsonb;
comment on column public.crm_vendas_imoveis.imoview is 'Andamento do envio ao Imoview; só a função crm-vendas-imoview grava.';

create or replace function public.crm_vendas_imoveis_guarda()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare
  via_funcao boolean := coalesce(current_setting('crm_vendas.funcao', true), '') = '1';
  servidor boolean := coalesce(auth.role(), '') = 'service_role';
begin
  if tg_op = 'INSERT' then
    if not servidor then new.imoview := null; end if;
    if not via_funcao then
      new.aprovado_em := null; new.aprovado_por := null; new.atualizado_em := null; new.obs_devolucao := null;
    end if;
    if new.status = 'aguardando' then new.enviado_em := now(); end if;
    return new;
  end if;
  if not servidor then new.imoview := old.imoview; end if;
  if not via_funcao then
    new.corretor_id := old.corretor_id; new.codigo := old.codigo;
    new.aprovado_em := old.aprovado_em; new.aprovado_por := old.aprovado_por;
    new.atualizado_em := old.atualizado_em; new.obs_devolucao := old.obs_devolucao;
  end if;
  if new.status = 'aguardando' and old.status <> 'aguardando' then
    new.enviado_em := now();
    insert into crm_vendas_imoveis_historico (imovel_id, texto)
    values (new.id, case when old.status = 'devolvido' then 'Reenviado após ajuste' else 'Enviado para aprovação' end);
  end if;
  new.alterado_em := now();
  return new;
end $function$;

create or replace function public.crm_vendas_imoview_reservar(p_imovel uuid)
 returns boolean language plpgsql security definer set search_path to 'public'
as $function$
begin
  update crm_vendas_imoveis set imoview = jsonb_build_object('estado', 'enviando', 'em', now())
   where id = p_imovel and status = 'ativo' and nullif(trim(codigo_imoview), '') is null
     and (imoview is null or imoview->>'estado' in ('erro', 'incerto', 'existe')
          or (imoview->>'estado' = 'enviando' and (imoview->>'em')::timestamptz < now() - interval '5 minutes'));
  return found;
end $function$;
revoke all on function public.crm_vendas_imoview_reservar(uuid) from public, anon, authenticated;
grant execute on function public.crm_vendas_imoview_reservar(uuid) to service_role;

-- Quem cadastra no Imoview, por corretor do CRM (código do usuário lá). Quem não está na lista entra pelo padrão (Marco).
insert into public.crm_vendas_config (chave, valor) values ('imoview', jsonb_build_object('unidade', 5766, 'usuario_padrao', 42, 'usuarios', jsonb_build_object(
  '3bd1438c-c30b-4f2c-82fc-095e2f40a5b4', 222, '57fcffed-b9ab-48ce-82cf-ead228218a58', 35,
  '6faafd05-abd3-4d14-94aa-9808641c55d1', 42, '13b06229-3804-4d68-b127-78c0038f927c', 322)))
on conflict (chave) do nothing;
