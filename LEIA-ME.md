# CRM Vendas — Projetar Imóveis

Regras do processo e da gamificação: documento "Processo de Vendas e Gamificação da Projetar Imóveis" (Claude Docs).

## Arquivos
- `index.html` — sistema de verdade (login do CRM Leads + Supabase). Aba Imóveis: cadastro em 7 etapas, nota do imóvel, aprovação do Marco.
- `demo.html` — versão de demonstração antiga (dados só no navegador). Não usar para cadastro real.
- Testar no Mac: launch.json `crm-vendas` → http://localhost:8897 (link direto de cadastro: `#novo`).

## Banco (Supabase jgdbnkwhmesgjvsymgma), tudo com prefixo `crm_vendas_`
- `crm_vendas_imoveis` — um imóvel por linha. `codigo` sequencial a partir de 1001 (criado sozinho), `codigo_imoview`, `status` (rascunho / aguardando / devolvido / ativo), `dados` (jsonb com todo o formulário), `nota`, `atualizado_em` (última atualização com o proprietário).
- `crm_vendas_imoveis_historico` — envio, aprovação, devolução, atualização.
- `crm_vendas_config` — `aprovadores` (user id do Marco) e `participantes` (ids de corretores do piloto: Fernando e Leonardo). Para liberar outro corretor, incluir o id dele em `participantes`.
- Funções: `crm_vendas_aprovar`, `crm_vendas_devolver`, `crm_vendas_registrar_atualizacao` (só por elas o imóvel vira ativo / devolvido / atualizado; um gatilho protege esses campos).
- Arquivos: bucket privado `crm-vendas`, pasta `<user id>/<imóvel id>/...`. O corretor vê os dele, o Marco vê todos.
- Login: o mesmo do CRM Leads (`usuarios_corretores` liga o usuário ao corretor).

## Funil de vendas (aba "Funil de vendas", tela inicial)
- É o funil "Atendimento" do CRM Leads (tabelas `funis`/`fases`/`leads`). Em 15/10/2026: "Atendimento" virou "Em atendimento", "Visita" virou "Visita realizada", "Agendamento de Visita" virou "Agendamento de visita"; criadas "Novo lead", "Não compareceu", "Perdido", "Descartado". Ids antigos mantidos. Mapa das fases em `crm_vendas_config.funil_vendas`.
- `crm_vendas_status` — status de cada coluna (o que se escolhe ao mover; `tipo` guia regras: agendamento, visita, noshow_cliente, noshow_corretor, proposta, venda, perdido, descartado).
- `crm_vendas_movimentos` — cada passagem: de/para, status, observação obrigatória, extras (data da visita, valor, honorário, tipo de venda...), corretor, quem, quando.
- Funções: `crm_vendas_mover_lead` (valida permissão, observação e campos obrigatórios por tipo) e `crm_vendas_novo_lead`.
- **+ Novo lead** (botão no Pré-atendimento e no Funil de vendas, desde 03/11/2026): o lead entra no **Pré-atendimento, fase "Novo Lead"**, e **fica com quem cadastrou** (corretor ou SDR; o gestor escolhe o corretor). `crm_vendas_novo_lead` liga a marca `crm_vendas.manter_corretor` para o gatilho `zz_crm_vendas_lead_para_sdr` não passar o lead para a SDR. A SDR **vê** todos os leads da **Nutrição** (política `sdr_ve_nutricao`, desde 22/11/2026; antes era o pré-atendimento, `sdr_ve_pre_atendimento`, removida), com o nome do corretor no cartão, mas só o dono ou o gestor move; no pré-atendimento e no funil de vendas ela vê só os dela; a Fila do dia de cada um mostra só os próprios leads. Não cadastra telefone repetido (8 últimos dígitos, qualquer corretor): ao digitar o WhatsApp a tela chama `crm_vendas_lead_existente` e mostra dono, funil, fase e o histórico do lead (movimentos + interações do CRM Leads) no lugar de salvar.
- Leads seguem a regra de acesso do CRM Leads: corretor vê os dele, admin vê todos.

## Pré-atendimento (SDR) e transferência
- Aba "Pré-atendimento" = funil "Pré Atendimento" do CRM Leads (`crm_vendas_config.funil_pre`). `crm_vendas_status.origem` diz em que funil cada status aparece (vendas / pre / ambos).
- `crm_vendas_config.sdrs` = ids de corretores que são SDR (vazio até contratar). Botão "Transferir atendimento" aparece para leads de SDR em qualquer etapa em aberto (desde 23/11/2026; não aparece em vendido, perdido ou descartado) e para o gestor. Função `crm_vendas_transferir`; sugestão do agenciador: `crm_vendas_sugerir_corretor`.
- Ao contratar o SDR: cadastrar como corretor + login (usuarios_corretores), incluir o id em `sdrs` e em `participantes`.
- Lead criado para corretor inativo vai para a SDR ativa (gatilho `lead_sem_corretor_inativo` → `crm_lead_sem_corretor_inativo`; antes ia para a Pamela).
- **Editar nome e telefone (SDR e gestor, desde 23/11/2026):** botão "✎ Editar nome/telefone" no cartão e na tela do lead. SDR: leads dela e os da Nutrição; gestor (`aprovadores`, não `crm_admins`): qualquer lead. Função `crm_vendas_editar_contato` (bloqueia telefone que já é de outro lead); cada campo alterado grava antes/depois em `crm_vendas_lead_edicoes`, que aparece no histórico do lead. Não conta como contato nem encerra tarefa.
- SDR atual (22/10/2026): Carolini Labes. Recebeu todos os leads da Pamela e os Hibernados de Meta Ads da Projetar Imóveis (58, registrados em `crm_vendas_movimentos` como `transferencia`).

## Histórico dos leads
- `crm_vendas_leads_historico` — gatilho `zz_crm_vendas_historico_lead` em `leads` grava toda criação e toda mudança de fase/funil/corretor, venha de onde vier (CRM Leads, CRM Vendas, automações), com `por` = usuário logado. O CRM Leads não guardava isso.
- Linhas com `origem = 'reconstruido'`: o que a Carol fez em 22–23/10, antes do gatilho existir (só a última mudança de cada lead).

## Relatórios da SDR no WhatsApp (mesmo modelo do CRM Aluguel)
- Números: `crm_vendas_sdr_resumo(inicio, fim, corretor)` (só service_role). "Mexer" no lead = interação registrada (`interacoes`, menos "Novo cadastro"), mudança de etapa feita por ela ou movimento no CRM Vendas.
- Mostra: leads trabalhados, contatos por tipo, mudanças de etapa e avanços, respostas (chegaram em Em atendimento), visitas agendadas, nutrição, descartes, passados para corretor, leads novos e tempo até o 1º contato, conversões, carteira agora por fase, nunca mexidos, novos esperando, parados 3+/7+ dias e o que aconteceu depois com os leads que passaram por ela.
- Edge function `crm-vendas-relatorio` (código em `supabase/functions/crm-vendas-relatorio/index.ts`, verify_jwt desligado, protegida por `?token=`). Token, instância e grupo em `crm_vendas_relatorio_config` (tabela só do servidor; o token também em `.token` nesta pasta, fora do git).
- Testar sem enviar: `POST .../functions/v1/crm-vendas-relatorio?token=...&acao=relatorio&tipo=dia&teste=1`. Reenviar: `&forcar=1`. Grupos do número: `GET ...&acao=grupos&instancia=Seguralta`.
- Envia pela instância Seguralta para o grupo **Pré-atendimento Projetar** (id em `crm_vendas_relatorio_config.grupo`). O número precisa estar no grupo.
- **Diário:** seg–sex 18h30 (o dia de hoje). **Semanal:** sábado 9h (sábado a sexta). **Mensal:** dia 1 às 8h05 (mês anterior). pg_cron `crm-vendas-relatorio-*` → `crm_vendas_chamar_relatorio(tipo)`.
- Cada envio fica em `crm_vendas_relatorios` (não manda duas vezes o mesmo período).
- **Conferência (lead por lead):** `POST ...&acao=detalhe&data=AAAA-MM-DD[&teste=1]` manda no grupo nome, telefone, fase atual e cada atualização do dia (movimentos + interações do CRM Leads, com a observação) dos leads da SDR, em partes de ~3500 caracteres. Números de `crm_vendas_sdr_detalhe(inicio, fim, corretor)` (só service_role). Pedido do Marco para 16/11/2026 (pg_cron `crm_vendas_conferencia_sdr_16_11`, 18h35, se apaga depois de rodar).

## Importar planilha de leads (botão "📥 Importar planilha" no Pré-atendimento, SDR e gestor — 15/11/2026)
- Feito para a planilha diária da **Construtora Carlessi** (colunas: Nome do lead, Empreendimento, Telefone, Interesse do lead, Preferência do lead, Observações, Feedback). A tela lê a 1ª aba no navegador (SheetJS 0.18.5 do cdnjs, carregado só nessa tela) e acha as colunas pelo nome: nome, telefone/celular/whats, empreend*, e junta interesse + preferência + observações.
- `crm_vendas_importar_leads(linhas, origem, gravar)`: com `gravar=false` só confere (prévia: novo / já é lead / telefone inválido / repetido na planilha); com `true` cria no **Pré-atendimento → Novo Lead** (o gatilho passa para a SDR), origem = mídia digitada (padrão "Construtora Carlessi"), campanha = empreendimento, observações no 1º movimento. Telefone que já é lead não duplica: grava "Novo cadastro" (selo "Voltou a se cadastrar" + aviso no grupo).

## Entrada (DESLIGADA em 03/11/2026)
- O Marco achou que não ficou bom para a SDR: ela cadastra à mão em "+ Novo lead". Aba escondida (`veEntrada` = false), `entrada_instancias` vazio (a função ignora o venda-ara) e gatilho `zz_crm_vendas_entrada_do_aluguel` desativado. Tabela e funções ficaram; para religar, desfazer esses três pontos.
- Como funcionava:
- `crm_vendas_entrada`: contatos do WhatsApp que ainda não viraram lead. Duas fontes:
  1. **Contatos marcados "Vendas" na Entrada do CRM Aluguel** (Milene/central e Thainara/ALUGUELARA) — gatilho `zz_crm_vendas_entrada_do_aluguel` em `crm_aluguel_contatos`. Em 27/10/2026 entraram os 9 dos últimos 30 dias.
  2. **Número de vendas na Evolution**: edge function `crm-vendas-entrada` (código em `supabase/functions/crm-vendas-entrada/index.ts`, verify_jwt desligado, `?token=` = o mesmo dos relatórios). Só atende instâncias listadas em `crm_vendas_relatorio_config.entrada_instancias` = **venda-ara** (o único número de vendas, decisão do Marco em 27/10/2026). Ligar: incluir o nome lá e `POST ...crm-vendas-entrada?token=...&acao=ligar_webhook&instancia=NOME` (ver antes `acao=webhook_atual` — a Evolution aceita **um** webhook por número). `acao=instancias` lista os números e para onde mandam hoje.
- Regras: grupos e números da casa (donos das instâncias e corretores) são ignorados; mesmo telefone já na Entrada (aberto ou com conversa nos últimos 120 dias) só atualiza a última mensagem; mede a 1ª resposta (minutos corridos).
- Botões: **Vendas** abre a janela "Mídia de origem" (WhatsApp, Meta Ads, Placa, Site, Instagram…) e cria o lead em "Novo Lead" do pré-atendimento (vai para a SDR), campanha "Entrada WhatsApp". Se o telefone já é lead, não duplica: grava "Novo cadastro" no lead existente (selo "Voltou a se cadastrar" + aviso no grupo). **Outros** só tira da Entrada. Função `crm_vendas_entrada_classificar`.
- O histórico do lead mostra "Chegou pela Entrada" com a mídia de origem e a primeira mensagem.

## Fila do dia (aba "Fila do dia")
- O que fazer hoje, por funil e em ordem de urgência: 🔁 voltaram a se cadastrar (últimos 30 dias, sem contato depois) → 🆕 novos do pré (mais recentes primeiro) → 📞 retornos do pré (1º ao 5º contato; atrasados e depois o contato mais antigo) → 🤝 em atendimento no funil de vendas (atrasados primeiro) → 💤 nutrição com retorno vencido.
- Quem tem contato registrado hoje sai da fila (menos quem tem aviso de atraso). Tudo calculado na tela (`telaFila` em `index.html`).
- Prazos por tentativa de contato e rapidez com lead novo: ficam para depois (decisão do Marco, 26/10/2026).

## Agenda de contatos do SDR (04/11/2026)
- Só para leads de SDR (`sdrs`), decisão do Marco: a janela "Mover lead" ganha **Próximo contato** (data e hora livres, sem prazo fixo; atalhos Amanhã / 2 dias / 1 semana / 1 mês só preenchem o campo) + "o que fazer" opcional. Não é obrigatório. Some em venda, perdido e descartado.
- Vai em `extras.proximo_contato` / `extras.proximo_nota` do movimento. Gatilho `crm_vendas_tarefa_do_movimento` (AFTER INSERT em `crm_vendas_movimentos`): **qualquer movimento do lead encerra a tarefa aberta** (`feito_em`, `feito_tipo`; transferência também) e, se veio próximo contato, cria outra em `crm_vendas_tarefas`. Tabela só leitura para a tela (RLS: gestor ou dono).
- Fila do dia: ⏰ agendados atrasados → 📅 agendados para hoje (por horário) no topo; quem tem contato agendado **sai das outras listas**; 🗓️ próximos agendados no fim. Cartão e ficha mostram "📅 Contato agendado".
- `crm_vendas_alertas()`: tipo novo **`agenda`** (passou da hora = amarelo; 24 h depois = vermelho). **"Parado" não vale** para lead com tarefa aberta (o combinado com o cliente manda).
- Painel: quadro "Agenda de contatos (SDR)" via `crm_vendas_agenda_resumo(ini, fim)` (só gestor): agendados, feitos no dia (ou antes), feitos depois, não feitos, abertos de hoje, % de cumprimento.

## Nutrição (aba "Nutrição")
- Funil "Nutrição" do CRM Leads (Hibernado, 15 dias … 360 dias). O retorno vence N dias depois que o lead entrou na coluna (`fase_atualizada_em`); Hibernado não tem data.
- Status `origem = 'nutricao'` em `crm_vendas_status`: "Retornar em N dias" (um por coluna). Aparecem para leads do pré, da nutrição, da SDR e para o gestor.
- `crm_vendas_mover_lead`: lead na nutrição usa os status do pré e da nutrição (não os de venda). Saindo da nutrição, a tentativa de contato volta para o "1º contato".

## Avisos no WhatsApp (o grupo é o centro de todas as notificações)
- **Todo aviso vai para o grupo Pré-atendimento Projetar** e também para o corretor envolvido (privado). Corretor sem telefone: só o grupo.
- Fila `crm_vendas_avisos`, preenchida por gatilhos: **transferência** (`crm_vendas_movimentos` tipo `transferencia`: dados do lead, visita, recado e para quem foi) e **recadastro** (`interacoes` "Novo cadastro").
- Sem aviso: lead passado para a SDR; troca de corretor direto em `leads` (não gera movimento); e lote feito por SQL com `select set_config('crm_vendas.sem_aviso', '1', true);` antes dos inserts (padrão quando o Claude faz transferência a pedido, salvo se pedirem o aviso). Para também não cobrar o prazo da transferência (aviso "prazo vencido"), marcar o movimento com `extras.sem_prazo = true` (respeitado por `crm_vendas_alertas`, desde 23/11/2026).
- Gestores no privado (`avisos_gestores`, telefones separados por vírgula): vazio desde 26/10 — o Marco acompanha pelo grupo.
- **Visita agendada:** todo movimento de agendamento (data obrigatória) gera aviso no grupo e ao corretor do lead, com data, imóvel, quem agendou e o resumo (gatilho `zz_crm_vendas_aviso_visita`).
- **Prazo da transferência:** `crm_vendas_config.prazo_transferencia_horas` (2). Em `crm_vendas_alertas()` o tipo `transferencia` fica amarelo até o prazo e vermelho depois (não vale para transferência para a SDR). Vencido → aviso ao corretor e ao grupo.
- Envio: edge function `crm-vendas-relatorio?acao=avisos` (pg_cron `crm-vendas-avisos`, a cada 2 min), pela instância Seguralta, só dentro de `avisos_horario` (8-21, Brasília); fora disso espera. Aviso com mais de 2 dias na fila é descartado. Ver sem enviar: `&teste=1`.
- "Novo cadastro" não conta mais como contato (nem no cartão, nem nos avisos de atraso).

## Atividades (aba "Atividades")
- `crm_vendas_atividades` — visita de prospecção e visita a imóvel na planta (foto + check-in GPS + descrição), post no Instagram (link + vídeo/estático), avaliação no Google (link + cliente), contato de pós-venda.
- `crm_vendas_reunioes` — presença na reunião semanal (só o Marco marca).
- Funções: `crm_vendas_metas_semana` (todas as metas da semana de um corretor), `crm_vendas_pos_venda` (lembretes 30/90 dias), `crm_vendas_base_antiga` (clientes sem contato há 90+ dias, para reativação), `crm_vendas_corretores_game` (quem pontua: participantes que não são SDR).
- Avisos de prazo: `crm_vendas_alertas()`; foto diária dos atrasos em `crm_vendas_atrasos_diarios` (pg_cron 18h).
- O SDR não tem pontuação.

## Pontuação (aba "Pontuação")
- `crm_vendas_ranking()` monta o ranking do semestre de calendário (jan–jun, jul–dez; 2º sem/2026 = teste, oficial a partir de 01/01/2027) chamando `crm_vendas_pontos_corretor(c)` para cada corretor do game. Tudo é calculado na hora a partir do funil, imóveis, atividades e das fotos diárias (`crm_vendas_atrasos_diarios`, `crm_vendas_carteira_diaria`, gravadas pelo pg_cron às 18h).
- Prêmio do 1º lugar: constante `PREMIO_SEMESTRE` no `index.html` (por início do semestre). 1º sem/2027 = curso ou mentoria de R$ 4.000. Semestre sem prêmio cadastrado não mostra a faixa.
- Regras: pontos só valem após a 1ª venda do semestre; agenciamento no máximo 42% do total; +50 a cada 4 semanas seguidas com todas as metas; total nunca negativo.

## Comissão (aba "Comissão", game trimestral)
- `crm_vendas_trimestre(ano, tri)`: categoria do trimestre e apurada, vendas e VGV, comissão de cada venda (no ato, final, diferença), recebimentos como agenciador e time Platina.
- 4º trimestre de 2026 é teste; em 01/01/2027 todos recomeçam em Ferro.
- Venda dividida exige o parceiro (`extras.parceiro`); cada um conta 1 venda e 50% do VGV e do honorário.
- Times da Platina: `crm_vendas_config.times` = {"<id do líder>": ["<id membro>", ...]} (ainda vazio).

## Painel (aba "Painel", só o gestor) e "Ver como"
- `crm_vendas_painel(ini, fim)`: movimento do período, taxas, atrasos, visão por corretor, funil agora, perdas e imóveis.
- Seletor "Ver como" no topo: o gestor vê o sistema filtrado como um corretor vê (só visualização; ações ficam no nome do gestor).

- **De onde vêm os leads** (`crm_vendas_painel_origens`): leads que entraram no período, por origem, e até onde cada um já chegou (contatado, respondeu, agendou, visitou, proposta, venda, descartado/perdido), mais a Entrada do WhatsApp no período.
- **Onde o funil trava**: leads em cada etapa agora, tempo médio na etapa, parados 7+ dias e tempo médio para sair (do histórico, desde 22/10/2026).

## Posse no 61º dia
- `crm_vendas_posse_pedidos` + cron horário `crm_vendas_pedidos_posse`: imóvel ativo com 61+ dias sem atualização abre pedido para o gestor (aba Aprovação e aviso no Painel). `crm_vendas_decidir_posse(pedido, 'transferir'|'manter', novo_corretor, obs)`.

## Descrição com IA (pelo plano Max do Marco, não pela API)
- Botão "Pedir descrição com IA" no cadastro (etapa "Sobre o imóvel") e na ficha: só marca `dados.pedir_descricao`. Imóvel enviado/ativo sem descrição também entra na fila sozinho.
- Tarefa agendada do Claude (app no Mac) **crm-vendas-descricoes-imoveis**: de hora em hora, 8h–19h, seg–sáb. Lê `crm_vendas_descricoes_pendentes()` e grava com `crm_vendas_salvar_descricao(id, json)` (em `dados.descricao_seo`). Só roda com o app do Claude aberto no Mac.
- A edge function `crm-vendas-descricao` (API, precisa de `ANTHROPIC_API_KEY`) ficou como alternativa, sem uso pela tela.

## Link de agenciamento no celular (`.../#novo`)
- O corretor abre o link, escolhe o nome e digita os **4 últimos números do celular** do cadastro de corretores (sem senha). 5 erros seguidos = bloqueio de 1 hora para aquele corretor. Aparecem na lista os corretores do game e quem estiver em `crm_vendas_config.link_extras` (hoje o Marco, pelo cadastro de corretor dele; não pontua). Regra em `crm_vendas_link_pode`. O gestor revisa e envia os imóveis "Em revisão" do próprio cadastro de corretor (achado pelo e-mail do login).
- Funções (abertas para quem não está logado): `crm_vendas_link_entrar` (devolve um token que vale 12h) e `crm_vendas_link_salvar` (grava a ficha). Tabelas só do servidor: `crm_vendas_link_sessoes`, `crm_vendas_link_tentativas`.
- A ficha é a mesma. Salva sozinha a cada "Próxima". "Enviar agenciamento" encerra o token: para cadastrar outro, pede nome e número de novo.
- Tudo o que vem do link entra com status **`revisao` ("Em revisão", amarelo)**, nunca direto para o gestor. O corretor, logado no CRM, abre ("✏️ Editar ficha"), ajusta e envia → `aguardando` (aí sim exige os obrigatórios).
- Arquivos do link: pasta `link/<token>/<imóvel>/...` no bucket `crm-vendas` (políticas `crm_vendas_arq_link_envia` / `_le`: o corretor dono do token lê depois; o gestor lê tudo).

## Proprietário (na ficha do imóvel)
- Etapa 6 "Proprietário e documentos": nome* e celular* (com DDD) do proprietário, CPF, e-mail, profissão, estado civil, endereço do proprietário e outros proprietários (sem RG e sem cônjuge, decisão do Marco 29/10). Fica em `dados` (prop_nome, prop_tel, prop_cpf, prop_email, prop_prof, prop_civil, prop_end, prop_outros). Nome e celular travam a etapa e o envio ao gestor.
- Esses campos são tirados de `crm_vendas_descricoes_pendentes()`: não vão para a IA da descrição.

## Descrição do anúncio: o que a IA devolve (01/11/2026)
- Além de título, meta, H1 e seções: `destaques` (lista curta), `url_slug` (endereço sugerido da página) e `schema` (etiqueta para colar no site). Regras na tarefa `crm-vendas-descricoes-imoveis`: abre com os trunfos, frases prontas proibidas, nunca rua/número/CEP em texto público. O Google não tem resultado especial para imóvel à venda (galeria conferida em 01/11/2026): o Schema só ajuda a ler a página.

## O que tem perto (Google Maps, 04/11/2026)
- Etapa 8 da ficha. O botão "Buscar no Google Maps" chama a função `crm-vendas-proximidades` (chave no secret `GOOGLE_MAPS_KEY`, projeto Google Cloud `crm-vendas-513712`, conta em avaliação gratuita). São 13 buscas por imóvel: 1 do endereço + mercado, farmácia, posto, padaria, banco, escolas (pública e particular saem da mesma busca, separadas pelo nome), creche, posto de saúde (por texto) + hospital, praça, academia e igreja. Raio de 3 km; fechados de vez ficam de fora.
- Limite de 150 buscas por dia no banco (`crm_vendas_google_reservar`, tabela `crm_vendas_google_uso`), porque a cota do Google não pôde ser editada. Isso dá cerca de 11 imóveis por dia.
- O corretor confere cada lugar (Ainda existe / Não existe → usar o próximo, escrever o que tem lá agora ou não citar). "Enviar para aprovação" só passa com tudo conferido e com o endereço igual ao da busca. No link do celular a etapa é opcional.
- Pontos fixos de Araranguá (Calçadão, Morro dos Conventos, Rodoviária, BR-101, UFSC/IFSC) têm coordenadas fixas do OpenStreetMap no código; só a distância é calculada.
- Fica guardado só `proximidades` (o que foi confirmado). Ao enviar, a lista do Google e as coordenadas são apagadas (regra do Google: coordenadas no máximo 30 dias); rascunho com busca de mais de 25 dias pede nova busca. A IA da descrição recebe `proximidades` e não recebe `perto_busca`/`perto_conf`.

## Endereço publicado
- https://marcomartinssm.github.io/crm-vendas-projetar/ (link direto de cadastro de imóvel: `.../#novo`)
- Repositório público `marcomartinssm/crm-vendas-projetar` (GitHub Pages, branch main, raiz). Para atualizar: commit + push na main; o site atualiza em ~1 minuto.
- O CRM Leads continua separado (`crmleads-projetar`), como segurança.

## Descartados (aba própria, 16/11/2026)
- A coluna "Descartado" saiu dos quadros do Pré-atendimento e do Funil de vendas. Os descartados ficam na aba **Descartados**: lista com motivo (último movimento do tipo descartado), observação, data, corretor, filtros por motivo e corretor.
- **Reativar** (gestor, dono do lead ou SDR) chama `crm_vendas_reativar_lead`: o lead volta para Pré-atendimento → Novo lead **com o mesmo corretor** e ganha o movimento "Reativado".
- **Recadastro**: o gatilho `crm_vendas_aviso_recadastro` (interação "Novo cadastro") continua avisando e, se o lead estiver descartado ou na Nutrição, devolve sozinho para Pré-atendimento → Novo lead (movimento "Voltou a se cadastrar"). Lead em andamento fica onde está.
- "Não responde mais" não descarta mais: os status 13 e 23 foram desativados e o novo "Não responde mais (vai para a nutrição, retorno em 90 dias)" leva para Nutrição → 90 dias (pré e vendas). Em "Perdido" o "Não responde mais" continua igual.
- Em 16/11/2026 os 23 que estavam descartados por "Não responde mais" foram para Nutrição → 90 dias (movimento com a observação da regra nova), e o "Não responde mais" de **Perdido** (status 12) foi desativado: no funil de vendas fica só a opção que vai para a nutrição.

## Vigia do servidor (aviso de queda no grupo)
- O GitHub (`.github/workflows/servidor-monitor.yml`) testa o Supabase a cada 5 minutos (3 tentativas). Se cair, avisa no grupo uma vez, com o passo a passo para reiniciar; quando voltar, avisa de novo com quanto tempo ficou fora.
- Quem manda a mensagem é a função `servidor-monitor`, que não depende do banco. Ela só aceita o token e o destino que estão nos segredos do GitHub (`MONITOR_TOKEN`, `MONITOR_DESTINO` = `instancia|grupo`); no código ficam só os hashes.
- O agendamento do GitHub pode atrasar alguns minutos.
- Queda de 03/11/2026 (12h–14h27): servidor do plano gratuito parou por falta de recurso. Depois disso as tarefas do sistema de disparos (jobs 4, 5 e 6) foram desligadas e o histórico do cron antes de 15/10 foi apagado.

## Abrir no Mac
```
python3 -m http.server 8897 --directory "/Users/marcomartins/Documents/IA e automações/Claude/CRM Vendas - CC"
```
Depois abrir http://localhost:8897 (entrar com o login do CRM Leads).

## Ainda não feito
- Endereço final: decidir junto com o CRM Leads.
- Time Platina em stand-by.

## Fluxo da visita (30/12/2026)
- Banco: `supabase/visita-corretor.sql`. SDR (ou gestor) agenda e **escolhe o corretor obrigatoriamente**; `crm_vendas_mover_lead` grava o agendamento no nome da SDR e já transfere (dois updates em `leads`: o relatório da SDR depende disso). Sai um aviso só (`transferencia`, com `extras.visita`).
- Corretor tem 2h (`prazo_transferencia_horas`) para falar com o cliente; status novo "Visita confirmada com o cliente" (tipo `confirmacao`, não muda a etapa). Qualquer contato registrado cumpre o prazo de 2h.
- Agendar de novo na mesma etapa = remarcar (`extras.remarcada`), não soma outra visita no painel.
- Cobrança do feedback: avisos `feedback` (1h depois da visita) e `feedback_prazo` (24h), só para visitas depois de `crm_vendas_config.cobranca_visita_desde`.
- Data da visita: aceita de 30 dias atrás até 120 dias à frente (tela e banco).
- Painel "Visitas por corretor": `crm_vendas_painel_visitas`.
