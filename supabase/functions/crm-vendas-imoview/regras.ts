// Regras da ficha do CRM → campos do Imoview. Sem acesso à rede nem ao banco, para dar para testar sozinho.
// deno-lint-ignore-file no-explicit-any
export type Ficha = Record<string, any>;

// "350.000" é trezentos e cinquenta mil, não 350. Aceita também "350.000,50" e "350000".
export function numBR(v: unknown): number {
  let s = String(v ?? "").replace(/[R$\s]/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) || s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  return Number(s) || 0;
}
export const digitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");

export function documentoValido(v: unknown): boolean {
  const d = digitos(v);
  if (/^(\d)\1+$/.test(d)) return false;
  const dv = (base: string, pesos: number[]) => {
    const r = [...base].reduce((t, n, i) => t + +n * pesos[i], 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  if (d.length === 11) {
    const p = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2];
    return dv(d.slice(0, 9), p.slice(1)) === +d[9] && dv(d.slice(0, 10), p) === +d[10];
  }
  if (d.length === 14) {
    const p = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    return dv(d.slice(0, 12), p.slice(1)) === +d[12] && dv(d.slice(0, 13), p) === +d[13];
  }
  return false;
}

const TIPO: Record<string, number> = { casa: 1, apto: 2, sala: 6, terreno: 19 };

// O que impede o envio, em palavras que o gestor entende.
export function faltas(d: Ficha): string[] {
  const f: string[] = [];
  if (!TIPO[d.tipo]) f.push("tipo do imóvel");
  if (!d.rua || !d.numero || !d.bairro || !d.cidade) f.push("endereço completo");
  const venda = numBR(d.venda);
  if (venda < 10000) f.push(`valor de venda (está ${venda.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })})`);
  if (!(numBR(d.area) > 0)) f.push("área");
  if (!String(d.prop_nome ?? "").trim()) f.push("nome do proprietário");
  if (digitos(d.prop_tel).length < 10) f.push("celular do proprietário com DDD");
  if (!documentoValido(d.prop_cpf)) f.push(digitos(d.prop_cpf) ? "CPF do proprietário (o número não confere)" : "CPF do proprietário");
  if (d.pedir_descricao || !d.descricao_seo?.secoes?.length) f.push("descrição do anúncio (a IA ainda está escrevendo, leva até 1 hora em horário comercial)");
  if (!(d.fotos_paths ?? []).length) f.push("fotos");
  return f;
}

export function descricao(d: Ficha): string {
  const s = d.descricao_seo ?? {};
  const partes = [s.h1, ...(s.secoes ?? []).map((x: any) => `${x.h2}\n${x.texto}`)];
  if (s.destaques?.length) partes.push("Destaques\n" + s.destaques.map((x: string) => `• ${x}`).join("\n"));
  return partes.filter(Boolean).join("\n\n").trim();
}

export const uf = (d: Ficha) => String(d.uf || "SC").trim().toUpperCase().slice(0, 2);

export function montar(d: Ficha, ctx: { usuario: number; unidade: number; codigo: number | string; corretor: string }) {
  const tem = (lista: string, item: string) => (d[lista] ?? []).includes(item);
  const inteiro = (v: unknown) => Math.round(numBR(v)) || undefined;
  const terreno = d.tipo === "terreno";
  const lote = terreno ? numBR(d.area) : numBR(d.area_terreno);
  const nota = [
    `Enviado pelo CRM Vendas (cód. ${ctx.codigo})`, `Captador: ${ctx.corretor}`,
    d.cep && `CEP ${d.cep}`, numBR(d.iptu) && `IPTU por ano: R$ ${numBR(d.iptu).toLocaleString("pt-BR")}`,
    d.medidas && `Medidas: ${d.medidas} m`,
  ].filter(Boolean).join(" · ");
  // JSON.stringify tira sozinho o que ficar undefined: só vai o que a ficha tem.
  return {
    codigousuario: ctx.usuario, codigounidade: ctx.unidade, finalidade: 2,
    destinacao: d.tipo === "sala" ? 2 : 1, codigotipo: TIPO[d.tipo],
    localchave: d.chave ? 1 : 2, placa: d.placa_arq ? 1 : d.placa_proib_arq ? 3 : 2,
    edificio: d.predio || undefined,
    aceitafinanciamento: d.fin ? d.fin === "sim" : undefined,
    aceitapermuta: d.perm ? d.perm === "sim" : undefined,
    valores: { valor: numBR(d.venda), valorcondominio: numBR(d.condominio) || undefined },
    areas: { areainterna: numBR(d.area), arealote: lote || undefined },
    endereco: {
      rua: String(d.rua).trim(), numero: String(d.numero).trim(), complemento: d.compl || undefined,
      bairro: String(d.bairro).trim(), cidade: String(d.cidade).trim(), estado: uf(d), pontoreferencia: String(d.ref ?? "").trim() || undefined,
    },
    caracteristicasinterna: terreno ? undefined : {
      numeroquartos: inteiro(d.quartos), numerosuites: inteiro(d.suites), numerobanhos: inteiro(d.banh), numerosalas: inteiro(d.salas),
      numeroandar: inteiro(d.andar), arcondicionado: tem("intr", "Ar-condicionado") || undefined, closet: tem("intr", "Closet") || undefined,
      mobiliado: tem("intr", "Mobiliado") || undefined, solmanha: tem("dest", "Sol da manhã") || undefined,
    },
    caracteristicasexterna: {
      numerovagas: inteiro(d.vagas), numeroelevador: inteiro(d.elevadores), numeroandares: inteiro(d.andares), unidadesporandar: inteiro(d.unid_andar),
      cercaeletrica: tem("ext", "Cerca elétrica") || undefined, circuitotv: tem("ext", "Câmeras") || undefined,
      jardim: tem("ext", "Jardim") || tem("lazer", "Jardim") || undefined, lavanderia: tem("intr", "Lavanderia") || undefined,
      portaoeletronico: tem("ext", "Portão eletrônico") || undefined, portaria24horas: tem("lazer", "Portaria 24h") || undefined,
    },
    lazer: {
      academia: tem("lazer", "Academia") || undefined, churrasqueira: tem("lazer", "Churrasqueira") || undefined, piscina: tem("lazer", "Piscina") || undefined,
      playground: tem("lazer", "Playground") || undefined, quadraesportiva: tem("lazer", "Quadra") || undefined, salaofestas: tem("lazer", "Salão de festas") || undefined,
    },
    rlvideo: d.video || undefined, // escrito assim mesmo na documentação do Imoview
    descricao: descricao(d), anotacoes: nota,
    proprietarios: [{ nome: String(d.prop_nome).trim(), cpfoucnpj: digitos(d.prop_cpf), telefone: digitos(d.prop_tel), email: d.prop_email || undefined, percentual: 100 }],
  };
}

// O Imoview recebe a ficha dentro do endereço do pedido, que tem limite de uns 8 mil caracteres.
export function emUrl(p: ReturnType<typeof montar>, limite = 7000): string {
  let q = encodeURIComponent(JSON.stringify(p));
  if (q.length <= limite) return q;
  const linhas = p.descricao.split("\n");
  while (q.length > limite && linhas.length > 1) { linhas.pop(); q = encodeURIComponent(JSON.stringify({ ...p, descricao: linhas.join("\n").trim() })); }
  return q;
}
