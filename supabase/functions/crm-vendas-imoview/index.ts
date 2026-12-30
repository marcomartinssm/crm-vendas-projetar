// CRM Vendas → Imoview → site. Só o gestor (aprovador) usa.
//
// POST multipart: acao, imovel (id) e, no envio, fotos (já reduzidas pela tela)
//   conferir  → { faltas: [...] }  nada é gravado
//   enviar    → confere duplicidade pelo endereço, cadastra e publica no site. "forcar=1" cadastra mesmo com endereço repetido
//   vincular  → usa o código que o Imoview já tinha para este endereço (não cadastra nem publica)
//   publicar  → só marca "Exibir no meu site" (quando o cadastro deu certo e a publicação falhou)
//
// O andamento fica em crm_vendas_imoveis.imoview: { estado, codigo, msg, em, fotos }
//   estados: enviando, erro, incerto, existe, cadastrado (fora do site), no_site, vinculado
// O Imoview recusa acesso de fora do Brasil: a tela chama com a região sa-east-1 (São Paulo).
// Segredo usado: IMOVIEW_CHAVE (chave de Integração; nunca vai para a tela).
// deno-lint-ignore-file no-explicit-any

import { createClient } from "npm:@supabase/supabase-js@2";
import { emUrl, faltas, montar, uf } from "./regras.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const db = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
const CHAVE = (Deno.env.get("IMOVIEW_CHAVE") ?? "").trim();
const API = "https://api.imoview.com.br";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-region" };
const responder = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });

async function imoview(caminho: string, opcoes: RequestInit = {}, segundos = 30) {
  const r = await fetch(API + caminho, { ...opcoes, headers: { ...(opcoes.headers ?? {}), chave: CHAVE, accept: "application/json" }, signal: AbortSignal.timeout(segundos * 1000) });
  const texto = await r.text();
  let j: any = {};
  try { j = JSON.parse(texto); } catch { /* página de erro em HTML */ }
  return { ok: r.ok, status: r.status, j, msg: String(j?.mensagem || j?.Message || `o Imoview respondeu com erro ${r.status}`).slice(0, 300) };
}

const anotar = async (id: string, imoview: Record<string, unknown>, historico?: string, extra: Record<string, unknown> = {}) => {
  const estado = { ...imoview, em: new Date().toISOString() };
  const { error } = await db.from("crm_vendas_imoveis").update({ imoview: estado, ...extra }).eq("id", id);
  if (error) console.error("gravar estado", error.message, JSON.stringify(estado));
  if (historico) await db.from("crm_vendas_imoveis_historico").insert({ imovel_id: id, texto: historico });
  return { ...estado, gravado: !error };
};

async function publicar(id: string, codigo: number, base: Record<string, unknown>) {
  try {
    const r = await imoview("/Imovel/AlterarPortaisImoveis", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imoveis: [{ codigoimovel: codigo, portais: [{ codigoportal: 0 }] }] }),
    });
    if (!r.ok) throw new Error(r.msg);
    return await anotar(id, { ...base, estado: "no_site", codigo }, "Publicado no site");
  } catch (e) {
    return await anotar(id, { ...base, estado: "cadastrado", codigo, msg: "Está no Imoview, mas não consegui publicar no site: " + (e as Error).message });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return responder({ erro: "Use POST." }, 405);

  const jwt = req.headers.get("Authorization") ?? "";
  const usuario = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY") ?? "", { global: { headers: { Authorization: jwt } } });
  const { data: aprovador } = await usuario.rpc("crm_vendas_aprovador");
  if (aprovador !== true) return responder({ erro: "Só o gestor pode enviar ao Imoview." }, 403);
  if (!CHAVE) return responder({ erro: "Falta ligar a chave do Imoview no servidor." }, 500);

  let form: FormData;
  try { form = await req.formData(); } catch { return responder({ erro: "Pedido inválido." }, 400); }
  const acao = String(form.get("acao") ?? ""), id = String(form.get("imovel") ?? "");
  const { data: im } = await db.from("crm_vendas_imoveis").select("*").eq("id", id).maybeSingle();
  if (!im) return responder({ erro: "Imóvel não encontrado." }, 404);
  const d = { ...im.dados, tipo: im.tipo };

  if (acao === "conferir") return responder({ faltas: faltas(d) });
  if (im.status !== "ativo") return responder({ erro: "Aprove o imóvel antes de enviar." }, 409);

  if (acao === "vincular") {
    const codigo = im.imoview?.codigo;
    if (im.imoview?.estado !== "existe" || !codigo) return responder({ erro: "Não há imóvel para vincular." }, 409);
    return responder({ imoview: await anotar(id, { estado: "vinculado", codigo }, `Vinculado ao imóvel ${codigo} do Imoview`, { codigo_imoview: String(codigo) }) });
  }
  if (acao === "publicar") {
    if (im.imoview?.estado !== "cadastrado") return responder({ erro: "Este imóvel não está esperando publicação." }, 409);
    return responder({ imoview: await publicar(id, Number(im.imoview.codigo), { fotos: im.imoview.fotos }) });
  }
  if (acao !== "enviar") return responder({ erro: "Ação desconhecida." }, 400);

  const f = faltas(d);
  if (f.length) return responder({ erro: "Falta: " + f.join(", ") + "." }, 422);
  const fotos = form.getAll("fotos").filter((x): x is File => x instanceof File);
  if (fotos.length !== (d.fotos_paths ?? []).length) return responder({ erro: "Nem todas as fotos chegaram. Tente de novo." }, 422);

  // Reserva o envio: dois cliques ou duas telas não cadastram o imóvel duas vezes.
  const { data: reservado, error: eReserva } = await db.rpc("crm_vendas_imoview_reservar", { p_imovel: id });
  if (eReserva || !reservado) return responder({ erro: "Este imóvel já foi enviado ou está sendo enviado agora. Atualize a página." }, 409);

  let pediu = false; // depois que o pedido de cadastro sai, um erro de conexão não garante que nada foi criado
  try {
    if (form.get("forcar") !== "1") {
      const v = await imoview("/Imovel/VerificarImovelPorEndereco?" + new URLSearchParams({
        finalidade: "2", endereco: String(d.rua).trim(), numero: String(d.numero).trim(), bairro: String(d.bairro).trim(), cidade: String(d.cidade).trim(), estado: uf(d),
        ...(d.compl ? { complemento: String(d.compl).trim() } : {}),
      }));
      if (!v.ok || typeof v.j.existe !== "boolean") throw new Error(v.msg);
      if (v.j.existe) return responder({ imoview: await anotar(id, { estado: "existe", codigo: v.j.codigo }) });
    }

    const [{ data: cfg }, { data: corretor }] = await Promise.all([
      db.from("crm_vendas_config").select("valor").eq("chave", "imoview").maybeSingle(),
      db.from("corretores").select("nome").eq("id", im.corretor_id).maybeSingle(),
    ]);
    const c = cfg?.valor;
    if (!c?.usuario_padrao || !c?.unidade) throw new Error("falta a configuração do Imoview no CRM");
    const parametros = montar(d, { usuario: c.usuarios?.[im.corretor_id] ?? c.usuario_padrao, unidade: c.unidade, codigo: im.codigo, corretor: corretor?.nome ?? "" });
    const corpo = new FormData();
    fotos.forEach((x, i) => corpo.append("fotos", x, `foto-${String(i + 1).padStart(2, "0")}.jpg`));

    pediu = true;
    const r = await imoview("/Imovel/IncluirImovel?parametros=" + emUrl(parametros), { method: "POST", body: corpo }, 110);
    const codigo = Number(r.j?.codigo);
    if (!r.ok) { pediu = r.status >= 500; throw new Error(r.msg); }
    if (!codigo) throw new Error("o Imoview não devolveu o código do imóvel");

    const base = { fotos: fotos.length };
    await anotar(id, { ...base, estado: "cadastrado", codigo }, `Cadastrado no Imoview com o código ${codigo}`, { codigo_imoview: String(codigo) });
    return responder({ imoview: await publicar(id, codigo, base) });
  } catch (e) {
    const msg = (e as Error).name === "TimeoutError" ? "o Imoview demorou demais para responder" : (e as Error).message;
    return responder({ imoview: await anotar(id, { estado: pediu ? "incerto" : "erro", msg }) });
  }
});
