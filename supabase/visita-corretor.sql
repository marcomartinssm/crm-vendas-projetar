-- Visita com corretor definido no agendamento, confirmação, cobrança do feedback e medição por corretor (30/12/2026)
alter table public.crm_vendas_status drop constraint crm_vendas_status_tipo_check;
alter table public.crm_vendas_status add constraint crm_vendas_status_tipo_check check (tipo = any (array['normal','contato','contato_feito','agendamento','confirmacao','visita','noshow_cliente','noshow_corretor','proposta','venda','perdido','descartado','nutricao','transferencia']));
insert into public.crm_vendas_status (fase_id, nome, tipo, ordem, ativo, origem)
select null, 'Visita confirmada com o cliente', 'confirmacao', 1, true, 'vendas'
where not exists (select 1 from public.crm_vendas_status where tipo = 'confirmacao');

alter table public.crm_vendas_avisos drop constraint crm_vendas_avisos_tipo_check;
alter table public.crm_vendas_avisos add constraint crm_vendas_avisos_tipo_check check (tipo = any (array['transferencia','recadastro','prazo','visita','feedback','feedback_prazo']));

-- Só cobra pelo WhatsApp visitas marcadas para depois desta data (as antigas não disparam mensagem)
insert into public.crm_vendas_config (chave, valor) values ('cobranca_visita_desde', to_jsonb(now())) on conflict (chave) do nothing;

create or replace function public.crm_vendas_mover_lead(p_lead uuid, p_status integer, p_obs text, p_extras jsonb default '{}'::jsonb)
 returns void language plpgsql security definer set search_path to 'public'
as $function$
declare
  cfg jsonb; pre jsonb; l record; s record; ex jsonb := coalesce(p_extras, '{}'::jsonb); obs text := nullif(trim(coalesce(p_obs, '')), '');
  no_pre boolean; no_nut boolean; destino_funil uuid; dv timestamptz; v_cor uuid; nome_cor text; passa boolean := false; tem_agenciador boolean;
begin
  select valor into cfg from crm_vendas_config where chave = 'funil_vendas';
  select valor into pre from crm_vendas_config where chave = 'funil_pre';
  select * into l from leads where id = p_lead;
  if l.id is null then raise exception 'Lead não encontrado.'; end if;
  if not (crm_is_admin() or crm_vendas_aprovador() or (crm_vendas_participa() and l.corretor_id = crm_meu_corretor())) then
    raise exception 'Você não pode mover este lead.';
  end if;
  select * into s from crm_vendas_status where id = p_status and ativo;
  if s.id is null then raise exception 'Escolha um status válido.'; end if;
  no_pre := l.funil_id = (pre->>'funil')::uuid;
  no_nut := l.funil_id = (select f.funil_id from fases f where f.id = (pre->>'nutricao')::uuid);
  if ((no_pre or no_nut) and s.origem = 'vendas') or (not no_pre and not no_nut and s.origem = 'pre') then raise exception 'Esse status não vale para a etapa atual do lead.'; end if;
  ex := ex - 'passou' - 'remarcada'; -- só o banco marca

  if s.tipo in ('contato', 'confirmacao') then
    if s.tipo = 'contato' and obs is null then raise exception 'Escreva a observação do contato.'; end if;
    if s.tipo = 'confirmacao' and l.fase_id::text is distinct from cfg->>'agendamento' then raise exception 'Só dá para confirmar a visita de um lead que está em Agendamento de visita.'; end if;
    insert into crm_vendas_movimentos (lead_id, de_fase, para_fase, status_id, status_nome, status_tipo, observacao, extras, corretor_id)
    values (p_lead, l.fase_id, l.fase_id, s.id, s.nome, s.tipo, obs, ex, l.corretor_id);
  else
    -- Agendar de novo na mesma etapa = remarcar a visita
    if s.fase_id = l.fase_id and s.tipo <> 'agendamento' then raise exception 'O lead já está nessa etapa.'; end if;
    if s.tipo in ('perdido','descartado') and obs is null then raise exception 'Escreva a observação explicando a perda.'; end if;
    if s.tipo = 'agendamento' then
      if coalesce(ex->>'data_visita', '') = '' then raise exception 'Informe a data e a hora da visita.'; end if;
      dv := (ex->>'data_visita')::timestamptz;
      if dv > now() + interval '120 days' or dv < now() - interval '30 days' then
        raise exception 'Confira a data da visita: ficou %.', to_char(dv at time zone 'America/Sao_Paulo', 'DD/MM/YYYY');
      end if;
      v_cor := nullif(ex->>'visita_corretor', '')::uuid;
      if v_cor is null and l.corretor_id is not null and not crm_vendas_e_sdr(l.corretor_id) then v_cor := l.corretor_id; end if;
      if v_cor is null then raise exception 'Escolha o corretor que vai fazer a visita. Se esse campo não aparece, atualize a página.'; end if;
      if crm_vendas_e_sdr(v_cor) then raise exception 'Escolha um corretor para a visita, não a SDR.'; end if;
      select nome into nome_cor from corretores where id = v_cor and ativo;
      if nome_cor is null then raise exception 'Escolha um corretor ativo.'; end if;
      passa := v_cor is distinct from l.corretor_id;
      ex := ex || jsonb_build_object('visita_corretor', v_cor);
      if passa then ex := ex || '{"passou": true}'; end if;
      if s.fase_id = l.fase_id then ex := ex || '{"remarcada": true}'; end if;
    end if;
    if s.tipo = 'proposta' and coalesce(ex->>'valor', '') = '' then raise exception 'Informe o valor da proposta.'; end if;
    if s.tipo = 'venda' and (coalesce(ex->>'valor', '') = '' or coalesce(ex->>'honorario', '') = '' or coalesce(ex->>'tipo_venda', '') = '') then
      raise exception 'Na venda, informe tipo, valor e honorário.';
    end if;
    select funil_id into destino_funil from fases where id = s.fase_id;
    update leads set fase_id = s.fase_id, funil_id = destino_funil,
      codigo_imovel = coalesce(nullif(trim(ex->>'codigo_imovel'), ''), codigo_imovel),
      valor_negociacao = case when s.tipo in ('proposta','venda') then (ex->>'valor')::numeric else valor_negociacao end
    where id = p_lead;
    -- O agendamento fica no nome de quem agendou (SDR); a visita e o feedback, no nome do corretor.
    insert into crm_vendas_movimentos (lead_id, de_fase, para_fase, status_id, status_nome, status_tipo, observacao, extras, corretor_id)
    values (p_lead, l.fase_id, s.fase_id, s.id, case when ex ? 'remarcada' then 'Visita remarcada' else s.nome end, s.tipo, obs, ex, l.corretor_id);
    if passa then
      -- Em passo separado: o relatório da SDR conta a visita agendada enquanto o lead ainda é dela
      update leads set corretor_id = v_cor where id = p_lead;
      tem_agenciador := exists (select 1 from leads x join crm_vendas_imoveis i on i.codigo::text = trim(x.codigo_imovel) and i.status = 'ativo' where x.id = p_lead);
      insert into crm_vendas_movimentos (lead_id, de_fase, para_fase, status_nome, status_tipo, observacao, extras, corretor_id)
      values (p_lead, s.fase_id, s.fase_id, 'Transferido para ' || nome_cor, 'transferencia', obs,
              jsonb_build_object('de_corretor', l.corretor_id, 'para_corretor', v_cor, 'roleta', not tem_agenciador, 'visita', ex->>'data_visita'), v_cor);
    end if;
  end if;

  if coalesce(ex->>'contato', '') <> '' then
    insert into interacoes (lead_id, corretor_id, tipo, descricao)
    values (p_lead, l.corretor_id, ex->>'contato', s.nome || coalesce(': ' || obs, ''));
  end if;
end $function$;

-- Agendou e já passou para o corretor: sai um aviso só (o da transferência, que leva os dados da visita)
create or replace function public.crm_vendas_aviso_visita()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
begin
  begin
    if new.status_tipo = 'agendamento' and coalesce(new.extras->>'passou', '') <> 'true' and coalesce(current_setting('crm_vendas.sem_aviso', true), '') <> '1' then
      insert into crm_vendas_avisos (tipo, lead_id, ref, corretor_id)
      values ('visita', new.lead_id, new.id::text, (select corretor_id from leads where id = new.lead_id))
      on conflict do nothing;
    end if;
  exception when others then raise warning 'crm_vendas_aviso_visita: %', sqlerrm;
  end;
  return null;
end $function$;

-- Visitas por corretor no período (conta a visita pelo dia em que estava marcada e só depois que o horário passou)
create or replace function public.crm_vendas_painel_visitas(p_ini timestamptz, p_fim timestamptz)
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare r jsonb;
begin
  if not crm_vendas_aprovador() then raise exception 'Só o gestor vê o painel.'; end if;
  with ag as (
    select m.lead_id, m.quando, (m.extras->>'data_visita')::timestamptz dv, coalesce((m.extras->>'visita_corretor')::uuid, m.corretor_id) cor,
           lead(m.quando) over (partition by m.lead_id order by m.quando) prox
    from crm_vendas_movimentos m where m.status_tipo = 'agendamento' and m.extras ? 'data_visita'),
  v as (
    select ag.*, res.status_tipo res, res.quando res_em,
           exists (select 1 from crm_vendas_movimentos c where c.lead_id = ag.lead_id and c.status_tipo = 'confirmacao' and c.quando > ag.quando and c.quando < coalesce(ag.prox, 'infinity')) conf
    from ag left join lateral (
      select x.status_tipo, x.quando from crm_vendas_movimentos x
      where x.lead_id = ag.lead_id and x.quando > ag.quando and x.quando < coalesce(ag.prox, 'infinity') and x.para_fase is distinct from x.de_fase
      order by x.quando limit 1) res on true
    where ag.dv >= p_ini and ag.dv < least(p_fim, now()) and not (ag.prox is not null and res.quando is null)), -- remarcada não conta duas vezes
  c as (
    select cor, count(*) marcadas, count(*) filter (where conf) confirmadas,
      count(*) filter (where res in ('visita','proposta','venda')) feitas,
      count(*) filter (where res in ('noshow_cliente','noshow_corretor')) nao_compareceu,
      count(*) filter (where res is null) sem_resultado,
      count(*) filter (where res in ('visita','proposta','venda','noshow_cliente','noshow_corretor')) respondidas,
      count(*) filter (where res in ('visita','proposta','venda','noshow_cliente','noshow_corretor') and res_em <= dv + interval '24 hours') no_prazo,
      round((avg(greatest(0, extract(epoch from res_em - dv) / 3600)) filter (where res in ('visita','proposta','venda','noshow_cliente','noshow_corretor')))::numeric, 1) media_h
    from v group by cor)
  select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('nome', k.nome) order by k.nome), '[]') into r from c left join corretores k on k.id = c.cor;
  return r;
end $function$;
revoke all on function public.crm_vendas_painel_visitas(timestamptz, timestamptz) from public, anon;
grant execute on function public.crm_vendas_painel_visitas(timestamptz, timestamptz) to authenticated, service_role;

-- Painel: remarcar não soma outra visita agendada
do $do$
declare d text := pg_get_functiondef('public.crm_vendas_painel(timestamptz,timestamptz)'::regprocedure);
  a text := 'from mov where status_tipo = ''agendamento'')';
begin
  if position('remarcada' in d) = 0 then
    if position(a in d) = 0 then raise exception 'painel mudou: ajuste à mão'; end if;
    execute replace(d, a, 'from mov where status_tipo = ''agendamento'' and coalesce(extras ? ''remarcada'', false) = false)');
  end if;
end $do$;

-- Quatro visitas gravadas com 2027 no lugar de 2026
update public.crm_vendas_movimentos set extras = extras || jsonb_build_object('data_visita', replace(extras->>'data_visita', '2027-', '2026-'), 'data_visita_digitada', extras->>'data_visita')
where id in (959, 1298, 1302, 1955) and extras->>'data_visita' like '2027-12-%';
