import { funcaoApp, type Env, type Props } from './base44';
import { abrirNoApp } from './pdf';

// ─────────────────────────────────────────────────────────────
// Gestão pelo conector: financeiro (caixa, contas, DRE), conciliação,
// nota fiscal e cronograma da produção.
//
// O servidor MCP chama as MESMAS funções que as telas usam (dadosFinanceiro,
// notaFiscal, cronograma) com o token do usuário. Empresa, perfil e recursos
// liberados continuam sendo decididos pelo app: Financeiro só para Administrador
// e Financeiro; cronograma completo para Administrador e Produção.
// As contas (saldo, fluxo, DRE) espelham src/lib/caixa.js e src/lib/financeiro.js.
// ─────────────────────────────────────────────────────────────

interface FerramentaGestao {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean | string>;
  acao: string;
}

const leitura = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const criacao = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const data = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const mesAno = { type: 'string', pattern: '^\\d{4}-\\d{2}$' };

const CATEGORIAS_PAGAR: Record<string, string> = {
  impostos: 'Impostos sobre venda', devolucoes: 'Descontos e devoluções', material: 'Material (chapas)', insumos: 'Insumos',
  mao_obra: 'Mão de obra da produção', frete: 'Frete e instalação terceirizada', comissao: 'Comissões', marketing: 'Marketing',
  despesa_fixa: 'Aluguel e contas fixas', salarios: 'Salários administrativos', pro_labore: 'Pró-labore', outros: 'Outras despesas',
  financeiro: 'Juros e tarifas bancárias', depreciacao: 'Depreciação de máquinas',
};
const CATEGORIAS_RECEBER: Record<string, string> = { vendas: 'Vendas (negociações)', outras_receitas: 'Outras receitas', rendimentos: 'Rendimentos e juros recebidos' };
const SETORES: Record<string, string> = { serra: 'Serra', meia: 'Meia-esquadria (45°)', montagem: 'Montagem', polimento: 'Polimento', instalacao: 'Instalação' };
const SITUACOES_ENTREGA = ['a_confirmar', 'aguardando', 'confirmada', 'remarcar'];

export const FERRAMENTAS_GESTAO: FerramentaGestao[] = [
  {
    name: 'resumo_financeiro',
    title: 'Resumo financeiro e caixa',
    description:
      'Gestão de caixa: saldo em cada conta bancária, contas a receber e a pagar (atrasadas, vencendo em 7 dias e a vencer), ' +
      'o que entrou e saiu no mês e o fluxo de caixa das próximas semanas com o saldo projetado. ' +
      'Só para os perfis Administrador e Financeiro.',
    inputSchema: { type: 'object', properties: { mes: { ...mesAno, description: 'Mês do resumo (AAAA-MM), padrão: mês atual' } }, additionalProperties: false },
    annotations: { ...leitura, title: 'Resumo financeiro e caixa' },
    acao: 'resumo_financeiro',
  },
  {
    name: 'listar_contas',
    title: 'Listar contas a pagar ou a receber',
    description: 'Lista contas a receber ou a pagar, com filtro por situação, texto e período de vencimento. Devolve o id de cada conta (para dar_baixa).',
    inputSchema: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['receber', 'pagar'] },
        situacao: { type: 'string', enum: ['atrasadas', 'vencem_7_dias', 'a_vencer', 'abertas', 'pagas', 'todas'], default: 'abertas' },
        busca: { type: 'string', description: 'Trecho da descrição, cliente, negociação ou fornecedor' },
        de: { ...data, description: 'Vencimento a partir de (AAAA-MM-DD)' },
        ate: { ...data, description: 'Vencimento até (AAAA-MM-DD)' },
        limite: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
      },
      required: ['tipo'],
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'Listar contas a pagar ou a receber' },
    acao: 'listar_contas',
  },
  {
    name: 'dre',
    title: 'DRE (demonstrativo de resultado)',
    description:
      'DRE mensal igual à do Financeiro: receita bruta, deduções, receita líquida, custo dos serviços, lucro bruto, despesas operacionais, ' +
      'EBITDA, resultado financeiro, depreciação e lucro líquido, com margens e ponto de equilíbrio. ' +
      'Regime realizado (pelo dia do pagamento), previsto (inclui o que está em aberto) ou competência.',
    inputSchema: {
      type: 'object',
      properties: {
        mes: { ...mesAno, description: 'Último mês da DRE (AAAA-MM), padrão: mês atual' },
        meses: { type: 'integer', minimum: 1, maximum: 12, default: 1, description: 'Quantos meses até o mês informado' },
        regime: { type: 'string', enum: ['realizado', 'previsto', 'competencia'], default: 'realizado' },
      },
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'DRE (demonstrativo de resultado)' },
    acao: 'dre',
  },
  {
    name: 'lancar_conta_pagar',
    title: 'Lançar conta a pagar',
    description:
      'Lança uma despesa no contas a pagar. Se a categoria não for informada, o HEROGRAN classifica pela descrição (mesma regra da tela). ' +
      'Confirme descrição, valor e vencimento com o usuário antes de lançar.',
    inputSchema: {
      type: 'object',
      properties: {
        descricao: { type: 'string' },
        valor: { type: 'number', exclusiveMinimum: 0 },
        vencimento: data,
        categoria: { type: 'string', enum: Object.keys(CATEGORIAS_PAGAR) },
        fornecedor: { type: 'string', description: 'Nome do fornecedor, opcional' },
        nf: { type: 'string', description: 'Número da nota do fornecedor, opcional' },
        competencia: { ...mesAno, description: 'Mês a que a despesa se refere (AAAA-MM), opcional' },
        observacao: { type: 'string' },
      },
      required: ['descricao', 'valor', 'vencimento'],
      additionalProperties: false,
    },
    annotations: { ...criacao, title: 'Lançar conta a pagar' },
    acao: 'lancar_conta_pagar',
  },
  {
    name: 'lancar_conta_receber',
    title: 'Lançar conta a receber',
    description: 'Lança um recebimento avulso no contas a receber (as parcelas das negociações ganhas já entram sozinhas). Confirme com o usuário antes.',
    inputSchema: {
      type: 'object',
      properties: {
        descricao: { type: 'string' },
        valor: { type: 'number', exclusiveMinimum: 0 },
        vencimento: data,
        categoria: { type: 'string', enum: Object.keys(CATEGORIAS_RECEBER), default: 'outras_receitas' },
        cliente: { type: 'string' },
        forma_pagamento: { type: 'string', description: 'Ex.: Pix, Boleto, Cartão' },
        observacao: { type: 'string' },
      },
      required: ['descricao', 'valor', 'vencimento'],
      additionalProperties: false,
    },
    annotations: { ...criacao, title: 'Lançar conta a receber' },
    acao: 'lancar_conta_receber',
  },
  {
    name: 'dar_baixa',
    title: 'Dar baixa em conta (pago/recebido)',
    description:
      'Marca uma conta a pagar como paga ou uma conta a receber como recebida, com data, valor e conta bancária. ' +
      'Use o id de listar_contas e confirme com o usuário antes.',
    inputSchema: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['receber', 'pagar'] },
        id: { type: 'string' },
        data_pagamento: { ...data, description: 'Padrão: hoje' },
        valor_pago: { type: 'number', exclusiveMinimum: 0, description: 'Padrão: o valor da conta' },
        conta_bancaria: { type: 'string', description: 'Nome da conta bancária, opcional (padrão: a principal)' },
      },
      required: ['tipo', 'id'],
      additionalProperties: false,
    },
    annotations: { ...criacao, title: 'Dar baixa em conta (pago/recebido)' },
    acao: 'dar_baixa',
  },
  {
    name: 'situacao_conciliacao',
    title: 'Situação da conciliação bancária',
    description:
      'Mostra a conciliação bancária: linhas do extrato importado que ainda estão pendentes, conciliadas e ignoradas, por conta, ' +
      'e as pendentes mais recentes. A conciliação em si (ler o extrato e confirmar os pares) é feita na tela do Financeiro; devolve o link.',
    inputSchema: { type: 'object', properties: { limite: { type: 'integer', minimum: 1, maximum: 50, default: 15 } }, additionalProperties: false },
    annotations: { ...leitura, title: 'Situação da conciliação bancária' },
    acao: 'situacao_conciliacao',
  },
  {
    name: 'listar_notas_fiscais',
    title: 'Listar notas fiscais',
    description:
      'Lista as notas fiscais (NF-e e NFS-e) da marmoraria ou de uma negociação: número, tipo, situação, valor, cliente, data e o link do PDF. ' +
      'Cancelamento e carta de correção são feitos na tela do Financeiro; para emitir use preparar_nota_fiscal e emitir_nota_fiscal.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string', description: 'Só as notas desta negociação, opcional' },
        tipo: { type: 'string', enum: ['nfe', 'nfse'] },
        status: { type: 'string', enum: ['processando', 'autorizada', 'rejeitada', 'cancelada', 'erro'] },
        limite: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
      },
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'Listar notas fiscais' },
    acao: 'listar_notas_fiscais',
  },
  {
    name: 'preparar_nota_fiscal',
    title: 'Preparar nota fiscal (prévia)',
    description:
      'Prepara a NF-e (peças e produtos) e a NFS-e (serviços) de uma negociação GANHA, com o mesmo cálculo da tela de emissão: ' +
      'itens, valores, frete, rateio do desconto, cliente e o que falta no cadastro. NÃO emite nada. ' +
      'Sempre use antes de emitir_nota_fiscal e mostre a prévia ao usuário. Leva de 15 a 40 segundos.',
    inputSchema: { type: 'object', properties: { negocio_id: { type: 'string' } }, required: ['negocio_id'], additionalProperties: false },
    annotations: { ...leitura, title: 'Preparar nota fiscal (prévia)' },
    acao: 'preparar_nota_fiscal',
  },
  {
    name: 'emitir_nota_fiscal',
    title: 'Emitir nota fiscal',
    description:
      'Emite a NF-e e/ou a NFS-e de uma negociação ganha, com os itens que preparar_nota_fiscal mostrou (o servidor recalcula, nada é digitado pela IA). ' +
      'Documento fiscal: só chame DEPOIS de mostrar a prévia e o usuário responder que quer emitir, e envie confirmacao = "EMITIR". ' +
      'Só para os perfis Administrador e Financeiro.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string' },
        tipos: { type: 'array', items: { type: 'string', enum: ['nfe', 'nfse'] }, description: 'Quais notas emitir (padrão: as que estiverem prontas)' },
        confirmacao: { type: 'string', enum: ['EMITIR'], description: 'Escreva EMITIR só depois do usuário confirmar a prévia' },
      },
      required: ['negocio_id', 'confirmacao'],
      additionalProperties: false,
    },
    annotations: { ...criacao, destructiveHint: true, title: 'Emitir nota fiscal' },
    acao: 'emitir_nota_fiscal',
  },
  {
    name: 'ver_cronograma',
    title: 'Ver cronograma da produção',
    description:
      'Cronograma da produção: cada serviço com cliente, prazo, situação da entrega e as etapas programadas por setor ' +
      '(serra, meia-esquadria 45°, montagem, polimento e instalação), com profissional, início, horas e se já foi concluída. ' +
      'Também mostra a equipe por setor. Devolve o producao_id de cada serviço.',
    inputSchema: {
      type: 'object',
      properties: {
        busca: { type: 'string', description: 'Trecho do serviço ou do cliente' },
        setor: { type: 'string', enum: Object.keys(SETORES), description: 'Só serviços com etapa neste setor' },
        so_atrasados: { type: 'boolean', description: 'Só serviços com prazo vencido e ainda não concluídos' },
        incluir_concluidos: { type: 'boolean', default: false },
      },
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'Ver cronograma da produção' },
    acao: 'ver_cronograma',
  },
  {
    name: 'concluir_etapa_cronograma',
    title: 'Concluir etapa do cronograma',
    description: 'Marca como concluída (ou reabre) a etapa de um setor num serviço do cronograma. Use o producao_id de ver_cronograma.',
    inputSchema: {
      type: 'object',
      properties: {
        producao_id: { type: 'string' },
        setor: { type: 'string', enum: Object.keys(SETORES) },
        reabrir: { type: 'boolean', description: 'true desfaz a conclusão' },
      },
      required: ['producao_id', 'setor'],
      additionalProperties: false,
    },
    annotations: { ...criacao, title: 'Concluir etapa do cronograma' },
    acao: 'concluir_etapa_cronograma',
  },
  {
    name: 'atualizar_entrega',
    title: 'Atualizar entrega do serviço',
    description: 'Atualiza a entrega de um serviço no cronograma: situação (a confirmar, aguardando, confirmada, remarcar) e as conferências (peças embaladas, obra liberada, saldo recebido).',
    inputSchema: {
      type: 'object',
      properties: {
        producao_id: { type: 'string' },
        situacao: { type: 'string', enum: SITUACOES_ENTREGA },
        embaladas: { type: 'boolean' },
        obra_liberada: { type: 'boolean' },
        saldo_recebido: { type: 'boolean' },
      },
      required: ['producao_id'],
      additionalProperties: false,
    },
    annotations: { ...criacao, title: 'Atualizar entrega do serviço' },
    acao: 'atualizar_entrega',
  },
];

// ── utilidades ────────────────────────────────────────────────
const hojeBR = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const brl = (v: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const cent = (v: unknown) => Math.round((Number(v) || 0) * 100);
const real = (c: number) => c / 100;
const somarDias = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const diasAte = (iso: string, hoje: string) => Math.round((Date.parse(`${iso}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 864e5);
const inicioSemana = (iso: string) => somarDias(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));
const normalizar = (t: unknown) => ` ${String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ')} `;
const linkApp = (env: Env, caminho: string) => `${env.APP_URL.replace(/\/$/, '')}${caminho}`;

const valorEntrada = (p: any) => (p.status === 'paga' ? Number(p.valor_pago ?? p.valor) : Number(p.valor) * (1 - (Number(p.taxa_pct) || 0) / 100));
const valorSaida = (c: any) => (c.status === 'paga' ? Number(c.valor_pago ?? c.valor) : Number(c.valor));
const dataEntrada = (p: any) => (p.status === 'paga' ? p.data_pagamento || p.vencimento : p.data_prevista || p.vencimento);
const dataSaida = (c: any) => (c.status === 'paga' ? c.data_pagamento || c.vencimento : c.vencimento);

function situacao(x: any, hoje: string) {
  if (x.status === 'paga') return 'paga';
  if (x.status === 'cancelada') return 'cancelada';
  if (!x.vencimento) return 'a_vencer';
  const n = diasAte(x.vencimento, hoje);
  return n < 0 ? 'atrasada' : n <= 7 ? 'vence_7_dias' : 'a_vencer';
}

// Mesma regra de classificarContaPagar (src/lib/financeiro.js)
const REGRAS_PAGAR: Array<[string, string[]]> = [
  ['pro_labore', ['pro labore', 'prolabore', 'retirada socio']],
  ['salarios', ['salario', 'folha', 'ferias', 'decimo', '13o', 'rescisao']],
  ['financeiro', ['juros', 'tarifa', 'iof', 'emprestimo', 'multa bancaria', 'cesta de servico', 'anuidade']],
  ['mao_obra', ['montador', 'ajudante', 'diaria', 'marmorista', 'empreita']],
  ['frete', ['frete', 'transporte', 'carreto', 'mudanca', 'instalacao terceir']],
  ['marketing', ['marketing', 'anuncio', 'instagram', 'facebook', 'google ads', 'trafego', 'panfleto', 'outdoor', 'brinde', 'feira']],
  ['depreciacao', ['depreciacao']],
  ['comissao', ['comissao', 'reserva tecnica', 'rt', 'arquiteto', 'arquiteta', 'indicacao']],
  ['impostos', ['imposto', 'das', 'simples nacional', 'icms', 'iss', 'inss', 'fgts', 'irpj', 'csll', 'pis', 'cofins', 'tributo', 'darf', 'iptu', 'ipva', 'alvara']],
  ['material', ['chapa', 'granito', 'marmore', 'quartzo', 'quartzito', 'silestone', 'dekton', 'porcelanato', 'pedra', 'limestone', 'travertino', 'onix', 'ardosia', 'cuba', 'torneira']],
  ['insumos', ['disco', 'serra', 'broca', 'rebolo', 'lixa', 'abrasivo', 'polidor', 'politriz', 'cola', 'massa', 'resina', 'epoxi', 'silicone', 'adesivo', 'fita', 'cera', 'impermeabilizante', 'ferramenta', 'diamantad', 'cantoneira', 'suporte', 'parafuso', 'bucha', 'embalagem', 'combustivel', 'diesel', 'gasolina']],
  ['despesa_fixa', ['aluguel', 'energia', 'luz', 'agua', 'internet', 'telefone', 'celular', 'salario', 'folha', 'pro labore', 'prolabore', 'vale', 'contador', 'contabilidade', 'sistema', 'software', 'herogran', 'seguro', 'condominio', 'mensalidade', 'assinatura', 'leasing', 'financiamento', 'consorcio']],
];
function classificarContaPagar(descricao: string, fornecedor = '') {
  const achar = (texto: string) => {
    const t = normalizar(texto);
    return REGRAS_PAGAR.find(([, chaves]) => chaves.some((k) => t.includes(k.length <= 3 ? ` ${k} ` : ` ${k}`)))?.[0];
  };
  return achar(descricao) || achar(fornecedor) || 'outros';
}

// Saldo das contas bancárias (src/lib/caixa.js → saldoContas)
function saldoContas(contas: any[], receber: any[], pagar: any[]) {
  const ativas = (contas || []).filter((c) => c.ativa !== false)
    .sort((a, b) => String(a.created_date || '').localeCompare(String(b.created_date || '')));
  if (!ativas.length) return { total: 0, porConta: [] as any[], semConta: true };
  const principal = ativas[0];
  const saldos = new Map<string, number>(ativas.map((c) => [c.id, cent(c.saldo_inicial)]));
  const inicio = new Map<string, string>(ativas.map((c) => [c.id, c.data_saldo_inicial || '']));
  const baixar = (item: any, sinal: number) => {
    if (item.status !== 'paga' || !item.data_pagamento) return;
    const id = item.conta_bancaria_id && saldos.has(item.conta_bancaria_id) ? item.conta_bancaria_id : (item.conta_bancaria_id ? null : principal.id);
    if (!id || item.data_pagamento < (inicio.get(id) || '')) return;
    saldos.set(id, (saldos.get(id) || 0) + sinal * cent(item.valor_pago ?? item.valor));
  };
  receber.forEach((r) => baixar(r, 1));
  pagar.forEach((p) => baixar(p, -1));
  return {
    total: real([...saldos.values()].reduce((a, b) => a + b, 0)),
    porConta: ativas.map((c) => ({ conta: c.nome, banco: c.banco || '', saldo: real(saldos.get(c.id) || 0) })),
    semConta: false,
  };
}

// Fluxo semanal (src/lib/financeiro.js → fluxoSemanal): semana atual + próximas
function fluxoSemanal(receber: any[], pagar: any[], hoje: string, saldoInicial: number, semanasAFrente = 6) {
  const atual = inicioSemana(hoje);
  const semanas = Array.from({ length: semanasAFrente }, (_, i) => ({ inicio: somarDias(atual, i * 7), entradas: 0, saidas: 0, saldo: 0 }));
  const achar = (iso: string) => semanas.find((s) => s.inicio === inicioSemana(iso));
  const lancar = (lista: any[], dataDe: (x: any) => string, valorDe: (x: any) => number, campo: 'entradas' | 'saidas') => {
    for (const x of lista) {
      if (x.status === 'cancelada' || x.status === 'paga') continue; // o pago já está no saldo de hoje
      let d = dataDe(x);
      if (!d) continue;
      if (d < hoje) d = hoje;
      const s = achar(d);
      if (s) s[campo] += valorDe(x);
    }
  };
  lancar(receber, dataEntrada, valorEntrada, 'entradas');
  lancar(pagar, dataSaida, valorSaida, 'saidas');
  let saldo = saldoInicial;
  return semanas.map((s) => {
    saldo += s.entradas - s.saidas;
    return { semana: `${s.inicio.slice(8, 10)}/${s.inicio.slice(5, 7)}`, entradas: brl(s.entradas), saidas: brl(s.saidas), saldo_projetado: brl(saldo) };
  });
}

// DRE (src/lib/financeiro.js → dreMensal + indicadoresDre)
const CONTAS_DRE: Record<string, { nome: string; sinal?: number }> = {
  vendas: { nome: 'Vendas (negociações)' }, outras_receitas: { nome: 'Outras receitas' },
  impostos: { nome: 'Impostos sobre venda', sinal: -1 }, taxas: { nome: 'Taxas de cartão e boleto', sinal: -1 }, devolucoes: { nome: 'Descontos e devoluções', sinal: -1 },
  material: { nome: 'Material (chapas)', sinal: -1 }, insumos: { nome: 'Insumos', sinal: -1 }, mao_obra: { nome: 'Mão de obra da produção', sinal: -1 }, frete: { nome: 'Frete e instalação terceirizada', sinal: -1 },
  comissao: { nome: 'Comissões', sinal: -1 }, marketing: { nome: 'Marketing', sinal: -1 }, despesa_fixa: { nome: 'Aluguel e contas fixas', sinal: -1 }, salarios: { nome: 'Salários administrativos', sinal: -1 }, pro_labore: { nome: 'Pró-labore', sinal: -1 }, outros: { nome: 'Outras despesas', sinal: -1 },
  rendimentos: { nome: 'Rendimentos e juros recebidos' }, financeiro: { nome: 'Juros e tarifas bancárias', sinal: -1 },
  depreciacao: { nome: 'Depreciação de máquinas', sinal: -1 },
};
const LINHAS_DRE = [
  { id: 'receita', nome: 'Receita bruta', filhos: ['vendas', 'outras_receitas'] },
  { id: 'deducoes', nome: '(−) Deduções', sinal: -1, filhos: ['impostos', 'taxas', 'devolucoes'] },
  { id: 'liquida', nome: '= Receita líquida' },
  { id: 'cpv', nome: '(−) Custo dos serviços', sinal: -1, filhos: ['material', 'insumos', 'mao_obra', 'frete'] },
  { id: 'bruto', nome: '= Lucro bruto' },
  { id: 'operacionais', nome: '(−) Despesas operacionais', sinal: -1, filhos: ['comissao', 'marketing', 'despesa_fixa', 'salarios', 'pro_labore', 'outros'] },
  { id: 'ebitda', nome: '= EBITDA (resultado operacional)' },
  { id: 'resfin', nome: '(+/−) Resultado financeiro', filhos: ['rendimentos', 'financeiro'] },
  { id: 'depreciacao_g', nome: '(−) Depreciação', sinal: -1, filhos: ['depreciacao'] },
  { id: 'resultado', nome: '= Lucro líquido' },
];
const CAT_PAGAR_DRE = new Set(['impostos', 'devolucoes', 'material', 'insumos', 'mao_obra', 'frete', 'comissao', 'marketing', 'despesa_fixa', 'salarios', 'pro_labore', 'outros', 'financeiro', 'depreciacao']);
const CAT_RECEBER_DRE = new Set(['vendas', 'outras_receitas', 'rendimentos']);

function mesDoRegime(x: any, modo: string) {
  if (x.status === 'cancelada') return null;
  if (modo === 'competencia') return (x.competencia || x.vencimento || '').slice(0, 7);
  if (x.status === 'paga') return (x.data_pagamento || x.vencimento || '').slice(0, 7);
  return modo === 'previsto' ? (x.vencimento || '').slice(0, 7) : null;
}

function mesesAte(fim: string, n: number) {
  const [a, m] = fim.split('-').map(Number);
  return Array.from({ length: n }, (_, k) => {
    const d = new Date(Date.UTC(a, m - 1 - (n - 1 - k), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}

function dreMensal(receber: any[], pagar: any[], meses: string[], modo: string) {
  const ids = [...LINHAS_DRE.map((l) => l.id), ...Object.keys(CONTAS_DRE)];
  const vazio = () => Object.fromEntries(ids.map((k) => [k, 0])) as Record<string, number>;
  const col: Record<string, Record<string, number>> = Object.fromEntries(meses.map((m) => [m, vazio()]));
  for (const p of receber) {
    const c = col[mesDoRegime(p, modo) || ''];
    if (!c) continue;
    const bruto = Number(p.valor) || 0;
    const entrou = p.status === 'paga' ? Number(p.valor_pago ?? p.valor) : bruto * (1 - (Number(p.taxa_pct) || 0) / 100);
    c[CAT_RECEBER_DRE.has(p.categoria) ? p.categoria : 'vendas'] += Math.max(bruto, entrou);
    c.taxas += Math.max(0, bruto - entrou);
  }
  for (const k of pagar) {
    const c = col[mesDoRegime(k, modo) || ''];
    if (!c) continue;
    c[CAT_PAGAR_DRE.has(k.categoria) ? k.categoria : 'outros'] += k.status === 'paga' ? Number(k.valor_pago ?? k.valor) : Number(k.valor) || 0;
  }
  for (const c of Object.values(col)) {
    for (const l of LINHAS_DRE) if (l.filhos) c[l.id] = l.filhos.reduce((t, f) => t + (CONTAS_DRE[f].sinal ? -c[f] : c[f]) * (l.sinal ? -1 : 1), 0);
    c.liquida = c.receita - c.deducoes;
    c.bruto = c.liquida - c.cpv;
    c.ebitda = c.bruto - c.operacionais;
    c.resultado = c.ebitda + c.resfin - c.depreciacao_g;
  }
  const total = vazio();
  for (const c of Object.values(col)) for (const k of ids) total[k] += c[k];
  return { col, total };
}

function indicadores(c: Record<string, number>) {
  const margemBruta = c.liquida > 0 ? (c.bruto / c.liquida) * 100 : null;
  const margemLiquida = c.liquida > 0 ? (c.resultado / c.liquida) * 100 : null;
  const contrib = c.liquida - c.cpv - c.comissao;
  const fixos = c.operacionais - c.comissao - c.resfin + c.depreciacao_g;
  const pontoEquilibrio = contrib > 0 && c.liquida > 0 ? fixos / (contrib / c.liquida) : null;
  const pct = (v: number | null) => (v === null ? null : `${v.toFixed(1).replace('.', ',')}%`);
  return { margem_bruta: pct(margemBruta), margem_liquida: pct(margemLiquida), ponto_equilibrio: pontoEquilibrio === null ? null : brl(pontoEquilibrio) };
}

function dreLegivel(c: Record<string, number>) {
  const linhas = LINHAS_DRE.map((l) => ({
    linha: l.nome,
    valor: brl(c[l.id]),
    ...(l.filhos ? { contas: l.filhos.filter((f) => c[f]).map((f) => ({ conta: CONTAS_DRE[f].nome, valor: brl(c[f]) })) } : {}),
  }));
  return { linhas, ...indicadores(c) };
}

// ── acesso às funções do app ──────────────────────────────────
const listarFin = async (env: Env, props: Props, entity: string, extra: Record<string, unknown> = {}) =>
  ((await funcaoApp(env, props, 'dadosFinanceiro', { entity, action: 'list', limit: 2000, ...extra })) as any).registros || [];

async function dadosCaixa(env: Env, props: Props) {
  const [receber, pagar, contas] = await Promise.all([
    listarFin(env, props, 'ParcelaReceber'),
    listarFin(env, props, 'ContaPagar'),
    listarFin(env, props, 'ContaBancaria').catch(() => []),
  ]);
  return { receber, pagar, contas };
}

function itemConta(x: any, tipo: string, hoje: string) {
  return {
    id: x.id,
    descricao: x.descricao || x.deal_title || '',
    ...(tipo === 'receber'
      ? { cliente: x.client_name || '', negociacao: x.deal_title || '', parcela: x.parcela || '', forma_pagamento: x.forma_pagamento || '', categoria: CATEGORIAS_RECEBER[x.categoria] || 'Vendas (negociações)' }
      : { fornecedor: x.fornecedor_nome || '', nf: x.nf || '', categoria: CATEGORIAS_PAGAR[x.categoria] || 'Outras despesas' }),
    valor: brl(Number(x.valor) || 0),
    vencimento: x.vencimento || '',
    situacao: situacao(x, hoje),
    ...(x.status === 'paga' ? { pago_em: x.data_pagamento || '', valor_pago: brl(Number(x.valor_pago ?? x.valor)) } : {}),
  };
}

async function cronogramaLer(env: Env, props: Props) {
  return (await funcaoApp(env, props, 'cronograma', { acao: 'ler' })) as any;
}

async function salvarCronograma(env: Env, props: Props, producaoId: string, mudar: (c: any) => string) {
  const lido = await cronogramaLer(env, props);
  if (lido.acesso !== 'completo') throw new Error('Seu perfil só vê o cronograma, não altera. Fale com o administrador.');
  const s = (lido.servicos || []).find((x: any) => String(x.id) === String(producaoId));
  if (!s) throw new Error('Serviço não encontrado no cronograma desta empresa.');
  const c = s.cronograma;
  if (!c || !(c.etapas || []).length) throw new Error('Este serviço ainda não tem etapas programadas no cronograma. Programe as etapas na tela do Cronograma.');
  const evento = mudar(c);
  const r = (await funcaoApp(env, props, 'cronograma', {
    acao: 'salvarServico',
    producao_id: String(producaoId),
    versao: c.versao || 0,
    etapas: c.etapas,
    pausa: c.pausa || { em: '', motivo: '' },
    cancelado: !!c.cancelado,
    entrega: c.entrega || {},
    evento,
  })) as any;
  return { servico: s.titulo, cliente: s.cliente, cronograma: r.cronograma };
}

function etapaLegivel(e: any, hoje: string) {
  return {
    setor: SETORES[e.setor] || e.setor,
    profissional: e.profissional || '',
    inicio: String(e.inicio || '').replace('T', ' ').slice(0, 16),
    horas: e.horas,
    concluida: !!e.concluida_em,
    ...(e.concluida_em ? { concluida_em: String(e.concluida_em).slice(0, 10) } : {}),
    ...(!e.concluida_em && e.previsto && String(e.previsto).slice(0, 10) < hoje ? { inicio_previsto_vencido: true } : {}),
  };
}


// ── nota fiscal ───────────────────────────────────────────────
const NOME_NOTA: Record<string, string> = { nfe: 'NF-e (peças e produtos)', nfse: 'NFS-e (serviços)' };

/** Mesmo cálculo da tela de emissão, feito pelo próprio HEROGRAN (página /preparar-nota no navegador na nuvem) */
const prepararNota = (env: Env, props: Props, negocioId: string) =>
  abrirNoApp(env, props, `/preparar-nota/${encodeURIComponent(negocioId)}`, '__herogranNota', 45_000, 'preparação da nota');

function motivosBloqueio(p: any) {
  const m: string[] = [];
  if (!p.cliente) m.push('Cliente da negociação não encontrado no cadastro de clientes.');
  if ((p.falta_no_cliente || []).length) m.push(`Falta no cadastro do cliente: ${p.falta_no_cliente.join(', ')}.`);
  if ((p.falta_na_empresa || []).length) m.push(`Falta na configuração fiscal da empresa: ${p.falta_na_empresa.join(', ')}.`);
  if (p.conflito_nfse) m.push('Os serviços desta NFS-e têm código de serviço ou alíquota de ISS diferentes no cadastro. Emita pela tela, separando as notas.');
  return m;
}

function previaLegivel(p: any, env: Env, negocioId: string) {
  const pend = motivosBloqueio(p);
  return {
    pronta: pend.length === 0 && Object.keys(p.notas || {}).length > 0,
    negociacao: p.negociacao,
    ambiente: p.ambiente === 'simulacao' ? 'simulação (nota de teste, sem valor fiscal)' : p.ambiente,
    orcamentos: (p.orcamentos || []).map((o: any) => ({ nome: o.nome, valor: brl(o.total) })),
    cliente: p.cliente ? { nome: p.cliente.nome, documento: p.cliente.documento } : null,
    ...(Number(p.desconto) > 0 ? { desconto_rateado: brl(p.desconto) } : {}),
    notas: Object.entries(p.notas || {}).map(([tipo, n]: any) => ({
      tipo: NOME_NOTA[tipo],
      itens: n.itens.map((i: any) => ({ descricao: i.descricao, quantidade: i.quantidade, valor: brl(Number(i.valor_total)) })),
      ...(Number(n.frete) > 0 ? { frete: brl(n.frete) } : {}),
      valor_total: brl(n.valor_total),
    })),
    ...(Object.keys(p.ja_emitidas || {}).length ? { ja_emitidas: Object.entries(p.ja_emitidas).map(([t, v]: any) => `${NOME_NOTA[t]} nº ${v.numero ?? '—'} (${v.status})`) } : {}),
    ...(pend.length ? { pendencias: pend } : {}),
    proximo_passo: pend.length ? 'Corrija as pendências no sistema (cadastro do cliente ou Configurações → Fiscal) e prepare de novo.' : 'Mostre a prévia ao usuário. Se ele confirmar, chame emitir_nota_fiscal com confirmacao = "EMITIR".',
    link: linkApp(env, `/negocio/${negocioId}`),
  };
}

// ── execução ──────────────────────────────────────────────────
export async function executarGestao(env: Env, props: Props, acao: string, args: Record<string, any>) {
  const hoje = hojeBR();

  switch (acao) {
    case 'resumo_financeiro': {
      const mes = /^\d{4}-\d{2}$/.test(String(args.mes || '')) ? String(args.mes) : hoje.slice(0, 7);
      const { receber, pagar, contas } = await dadosCaixa(env, props);
      const saldo = saldoContas(contas, receber, pagar);
      const grupo = (lista: any[], valorDe: (x: any) => number) => {
        const out: Record<string, { quantidade: number; total: string; _c: number }> = {};
        for (const s of ['atrasada', 'vence_7_dias', 'a_vencer']) out[s] = { quantidade: 0, total: brl(0), _c: 0 };
        for (const x of lista) {
          const s = situacao(x, hoje);
          if (!out[s]) continue;
          out[s].quantidade++;
          out[s]._c += cent(valorDe(x));
        }
        return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { quantidade: v.quantidade, total: brl(real(v._c)) }]));
      };
      const doMes = (lista: any[], valorDe: (x: any) => number) =>
        real(lista.filter((x) => x.status === 'paga' && String(x.data_pagamento || '').slice(0, 7) === mes).reduce((t, x) => t + cent(valorDe(x)), 0));
      const entrou = doMes(receber, (x) => Number(x.valor_pago ?? x.valor));
      const saiu = doMes(pagar, (x) => Number(x.valor_pago ?? x.valor));
      return {
        hoje,
        saldo_em_conta: saldo.semConta ? 'Nenhuma conta bancária cadastrada no Financeiro.' : { total: brl(saldo.total), por_conta: saldo.porConta.map((c) => ({ ...c, saldo: brl(c.saldo) })) },
        a_receber: grupo(receber, valorEntrada),
        a_pagar: grupo(pagar, valorSaida),
        mes: { mes, recebido: brl(entrou), pago: brl(saiu), resultado_de_caixa: brl(entrou - saiu) },
        fluxo_de_caixa_proximas_semanas: fluxoSemanal(receber, pagar, hoje, saldo.total),
        link: linkApp(env, '/financeiro'),
      };
    }

    case 'listar_contas': {
      const tipo = args.tipo === 'pagar' ? 'pagar' : 'receber';
      const lista = await listarFin(env, props, tipo === 'pagar' ? 'ContaPagar' : 'ParcelaReceber');
      const filtro = String(args.situacao || 'abertas');
      const busca = normalizar(args.busca).trim();
      const limite = Math.min(Math.max(Number(args.limite) || 30, 1), 100);
      const sel = lista.filter((x: any) => {
        const s = situacao(x, hoje);
        if (s === 'cancelada') return false;
        if (filtro === 'atrasadas' && s !== 'atrasada') return false;
        if (filtro === 'vencem_7_dias' && s !== 'vence_7_dias') return false;
        if (filtro === 'a_vencer' && s !== 'a_vencer') return false;
        if (filtro === 'abertas' && s === 'paga') return false;
        if (filtro === 'pagas' && s !== 'paga') return false;
        if (args.de && String(x.vencimento || '') < args.de) return false;
        if (args.ate && String(x.vencimento || '') > args.ate) return false;
        if (busca && !normalizar(`${x.descricao} ${x.deal_title} ${x.client_name} ${x.fornecedor_nome}`).includes(busca)) return false;
        return true;
      }).sort((a: any, b: any) => String(a.vencimento || '').localeCompare(String(b.vencimento || '')));
      const total = real(sel.reduce((t: number, x: any) => t + cent(x.valor), 0));
      return { tipo, situacao: filtro, encontradas: sel.length, total: brl(total), contas: sel.slice(0, limite).map((x: any) => itemConta(x, tipo, hoje)) };
    }

    case 'dre': {
      const fim = /^\d{4}-\d{2}$/.test(String(args.mes || '')) ? String(args.mes) : hoje.slice(0, 7);
      const n = Math.min(Math.max(Number(args.meses) || 1, 1), 12);
      const regime = ['realizado', 'previsto', 'competencia'].includes(args.regime) ? args.regime : 'realizado';
      const { receber, pagar } = await dadosCaixa(env, props);
      const meses = mesesAte(fim, n);
      const { col, total } = dreMensal(receber, pagar, meses, regime);
      return {
        regime,
        periodo: n === 1 ? fim : `${meses[0]} a ${fim}`,
        ...(n === 1 ? dreLegivel(col[fim]) : {
          total_do_periodo: dreLegivel(total),
          por_mes: meses.map((m) => ({ mes: m, receita_liquida: brl(col[m].liquida), lucro_bruto: brl(col[m].bruto), ebitda: brl(col[m].ebitda), lucro_liquido: brl(col[m].resultado) })),
        }),
        link: linkApp(env, '/financeiro?v=dre'),
      };
    }

    case 'lancar_conta_pagar': {
      const descricao = String(args.descricao || '').trim().slice(0, 200);
      const valor = Number(args.valor);
      if (!descricao || !(valor > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(args.vencimento || ''))) throw new Error('Informe descrição, valor e vencimento (AAAA-MM-DD).');
      const fornecedor = String(args.fornecedor || '').trim().slice(0, 120);
      const categoria = CATEGORIAS_PAGAR[args.categoria] ? args.categoria : classificarContaPagar(descricao, fornecedor);
      const r = (await funcaoApp(env, props, 'dadosFinanceiro', {
        entity: 'ContaPagar', action: 'create',
        data: {
          descricao, valor: +valor.toFixed(2), vencimento: args.vencimento, categoria, status: 'aberta',
          ...(fornecedor ? { fornecedor_nome: fornecedor } : {}),
          ...(args.nf ? { nf: String(args.nf).slice(0, 40) } : {}),
          ...(/^\d{4}-\d{2}$/.test(String(args.competencia || '')) ? { competencia: args.competencia } : {}),
          observacao: [String(args.observacao || '').trim(), `Lançada por ${props.nickname} pelo assistente de IA.`].filter(Boolean).join(' '),
        },
      })) as any;
      return { success: true, conta: itemConta(r.registro, 'pagar', hoje), link: linkApp(env, '/financeiro?v=pagar') };
    }

    case 'lancar_conta_receber': {
      const descricao = String(args.descricao || '').trim().slice(0, 200);
      const valor = Number(args.valor);
      if (!descricao || !(valor > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(args.vencimento || ''))) throw new Error('Informe descrição, valor e vencimento (AAAA-MM-DD).');
      const r = (await funcaoApp(env, props, 'dadosFinanceiro', {
        entity: 'ParcelaReceber', action: 'create',
        data: {
          descricao, valor: +valor.toFixed(2), vencimento: args.vencimento, status: 'aberta', origem: 'manual',
          categoria: CATEGORIAS_RECEBER[args.categoria] ? args.categoria : 'outras_receitas',
          ...(args.cliente ? { client_name: String(args.cliente).slice(0, 120) } : {}),
          ...(args.forma_pagamento ? { forma_pagamento: String(args.forma_pagamento).slice(0, 60) } : {}),
          observacao: [String(args.observacao || '').trim(), `Lançada por ${props.nickname} pelo assistente de IA.`].filter(Boolean).join(' '),
        },
      })) as any;
      return { success: true, conta: itemConta(r.registro, 'receber', hoje), link: linkApp(env, '/financeiro?v=receber') };
    }

    case 'dar_baixa': {
      const tipo = args.tipo === 'pagar' ? 'pagar' : 'receber';
      const entity = tipo === 'pagar' ? 'ContaPagar' : 'ParcelaReceber';
      const atual = (await listarFin(env, props, entity, { extraFilters: { id: String(args.id || '') }, limit: 1 }))[0];
      if (!atual) throw new Error('Conta não encontrada nesta empresa.');
      if (atual.status === 'paga') throw new Error(`Esta conta já está baixada (em ${atual.data_pagamento || '—'}).`);
      if (atual.status === 'cancelada') throw new Error('Esta conta está cancelada.');
      const dataPag = /^\d{4}-\d{2}-\d{2}$/.test(String(args.data_pagamento || '')) ? args.data_pagamento : hoje;
      const valorPago = Number(args.valor_pago) > 0 ? +Number(args.valor_pago).toFixed(2) : Number(atual.valor);
      let conta_bancaria_id: string | undefined;
      if (args.conta_bancaria) {
        const contas = await listarFin(env, props, 'ContaBancaria');
        const alvo = normalizar(args.conta_bancaria).trim();
        const achada = contas.find((c: any) => c.ativa !== false && normalizar(`${c.nome} ${c.banco}`).includes(alvo));
        if (!achada) throw new Error(`Conta bancária "${args.conta_bancaria}" não encontrada. Contas: ${contas.filter((c: any) => c.ativa !== false).map((c: any) => c.nome).join(', ') || 'nenhuma'}.`);
        conta_bancaria_id = achada.id;
      }
      const r = (await funcaoApp(env, props, 'dadosFinanceiro', {
        entity, action: 'update', id: atual.id,
        data: { status: 'paga', data_pagamento: dataPag, valor_pago: valorPago, ...(conta_bancaria_id ? { conta_bancaria_id } : {}) },
      })) as any;
      return { success: true, conta: itemConta(r.registro, tipo, hoje) };
    }

    case 'situacao_conciliacao': {
      const [linhas, contas] = await Promise.all([listarFin(env, props, 'LinhaExtrato', { sort: '-data' }), listarFin(env, props, 'ContaBancaria').catch(() => [])]);
      const nomeConta = new Map(contas.map((c: any) => [c.id, c.nome]));
      const porConta: Record<string, any> = {};
      for (const l of linhas) {
        const k = String(nomeConta.get(l.conta_bancaria_id) || 'Sem conta');
        porConta[k] ||= { pendentes: 0, conciliadas: 0, ignoradas: 0, valor_pendente_c: 0 };
        if (l.status === 'conciliada') porConta[k].conciliadas++;
        else if (l.status === 'ignorada') porConta[k].ignoradas++;
        else { porConta[k].pendentes++; porConta[k].valor_pendente_c += cent(l.valor); }
      }
      const limite = Math.min(Math.max(Number(args.limite) || 15, 1), 50);
      const pendentes = linhas.filter((l: any) => l.status !== 'conciliada' && l.status !== 'ignorada')
        .sort((a: any, b: any) => String(b.data || '').localeCompare(String(a.data || '')));
      return {
        linhas_importadas: linhas.length,
        por_conta: Object.entries(porConta).map(([conta, v]: any) => ({ conta, pendentes: v.pendentes, conciliadas: v.conciliadas, ignoradas: v.ignoradas, saldo_das_pendentes: brl(real(v.valor_pendente_c)) })),
        pendentes_recentes: pendentes.slice(0, limite).map((l: any) => ({
          data: l.data, descricao: l.descricao, valor: brl(Number(l.valor) || 0), conta: nomeConta.get(l.conta_bancaria_id) || '',
          ...(l.sugestao?.descricao || l.sugestao?.categoria ? { sugestao_da_ia: [l.sugestao.descricao, l.sugestao.categoria].filter(Boolean).join(' · ') } : {}),
        })),
        observacao: linhas.length ? 'Para importar extrato e confirmar os pares, use a conciliação no Financeiro.' : 'Nenhum extrato importado ainda. Importe o extrato (PDF ou foto) na conciliação do Financeiro.',
        link: linkApp(env, '/financeiro?v=conciliacao'),
      };
    }

    case 'listar_notas_fiscais': {
      const r = (await funcaoApp(env, props, 'notaFiscal', args.negocio_id
        ? { acao: 'doNegocio', deal_id: String(args.negocio_id) }
        : { acao: 'listar', filtros: { ...(args.tipo ? { tipo: args.tipo } : {}), ...(args.status ? { status: args.status } : {}) } })) as any;
      let notas = r.notas || [];
      if (args.negocio_id) notas = notas.filter((n: any) => (!args.tipo || n.tipo === args.tipo) && (!args.status || n.status === args.status));
      const limite = Math.min(Math.max(Number(args.limite) || 30, 1), 100);
      return {
        encontradas: notas.length,
        notas: notas.slice(0, limite).map((n: any) => ({
          id: n.id, tipo: n.tipo === 'nfe' ? 'NF-e (produto)' : 'NFS-e (serviço)', numero: n.numero ?? null, serie: n.serie || '',
          status: n.status, ambiente: n.ambiente || 'simulacao', valor: brl(Number(n.valor_total) || 0),
          cliente: n.client_name || '', negociacao: n.deal_title || '', emitida_em: String(n.emitida_em || '').slice(0, 10),
          ...(n.url_pdf ? { pdf: n.url_pdf } : {}),
          ...(n.status === 'rejeitada' || n.status === 'erro' ? { motivo: n.motivo_rejeicao || '' } : {}),
          ...(n.status === 'cancelada' ? { cancelada_em: String(n.cancelada_em || '').slice(0, 10), motivo_cancelamento: n.motivo_cancelamento || '' } : {}),
        })),
        observacao: 'Cancelamento e carta de correção ficam na tela do Financeiro.',
        link: linkApp(env, '/financeiro?v=notas'),
      };
    }

    case 'preparar_nota_fiscal': {
      const prev = await prepararNota(env, props, String(args.negocio_id || ''));
      return prev.ok ? previaLegivel(prev, env, String(args.negocio_id)) : { pronta: false, motivo: prev.erro };
    }

    case 'emitir_nota_fiscal': {
      if (args.confirmacao !== 'EMITIR') throw new Error('Mostre a prévia (preparar_nota_fiscal) e só emita depois do usuário confirmar, com confirmacao = "EMITIR".');
      const negocioId = String(args.negocio_id || '');
      const prev = await prepararNota(env, props, negocioId);
      if (!prev.ok) throw new Error(prev.erro || 'Não foi possível preparar a nota.');
      const bloqueios = motivosBloqueio(prev);
      if (bloqueios.length) return { emitida: false, motivo: 'A nota ainda não pode ser emitida.', pendencias: bloqueios, link: linkApp(env, `/negocio/${negocioId}`) };
      const prontas = Object.keys(prev.notas || {});
      const pedidos = Array.isArray(args.tipos) && args.tipos.length ? args.tipos.filter((t: string) => prontas.includes(t)) : prontas;
      if (!pedidos.length) return { emitida: false, motivo: 'Nenhuma das notas pedidas está pronta para emitir (pode já ter sido emitida).', ja_emitidas: prev.ja_emitidas };
      const resultados: any[] = [];
      for (const tipo of pedidos) {
        const n = prev.notas[tipo];
        try {
          const r = (await funcaoApp(env, props, 'notaFiscal', {
            acao: 'emitir', deal_id: negocioId, client_id: prev.cliente.id, tipo, itens: n.itens, frete: n.frete, valor_total: n.valor_total,
          })) as any;
          const nota = r.nota || {};
          resultados.push({ tipo: NOME_NOTA[tipo], emitida: nota.status !== 'rejeitada' && nota.status !== 'erro', numero: nota.numero ?? null, status: nota.status, valor: brl(Number(nota.valor_total ?? n.valor_total)), ...(nota.url_pdf ? { pdf: nota.url_pdf } : {}), ...(nota.motivo_rejeicao ? { motivo: nota.motivo_rejeicao } : {}) });
        } catch (e) {
          resultados.push({ tipo: NOME_NOTA[tipo], emitida: false, erro: (e as Error).message });
        }
      }
      return {
        negociacao: prev.negociacao,
        ambiente: prev.ambiente === 'simulacao' ? 'simulação (nota de teste, sem valor fiscal)' : prev.ambiente,
        notas: resultados,
        link: linkApp(env, `/negocio/${negocioId}`),
      };
    }

    case 'ver_cronograma': {
      const lido = await cronogramaLer(env, props);
      const busca = normalizar(args.busca).trim();
      const servicos = (lido.servicos || []).filter((s: any) => {
        if (!args.incluir_concluidos && s.concluido) return false;
        if (s.cronograma?.cancelado) return false;
        if (busca && !normalizar(`${s.titulo} ${s.cliente}`).includes(busca)) return false;
        if (args.setor && !(s.cronograma?.etapas || []).some((e: any) => e.setor === args.setor)) return false;
        if (args.so_atrasados && !(s.prazo && s.prazo < hoje && !s.concluido)) return false;
        return true;
      });
      return {
        acesso: lido.acesso === 'tv' ? 'só visualização' : 'completo',
        servicos: servicos.map((s: any) => {
          const c = s.cronograma;
          const etapas = (c?.etapas || []).slice().sort((a: any, b: any) => String(a.inicio).localeCompare(String(b.inicio)));
          const proxima = etapas.find((e: any) => !e.concluida_em);
          return {
            producao_id: s.id, servico: s.titulo, cliente: s.cliente || '', prazo: s.prazo || '',
            ...(s.prazo && s.prazo < hoje && !s.concluido ? { atrasado: true } : {}),
            programado: !!etapas.length,
            ...(proxima ? { proxima_etapa: SETORES[proxima.setor] || proxima.setor } : etapas.length ? { todas_etapas_concluidas: true } : {}),
            ...(c?.pausa ? { pausado: true, motivo_pausa: c.pausa.motivo || '' } : {}),
            entrega: c?.entrega?.situacao || 'a_confirmar',
            etapas: etapas.map((e: any) => etapaLegivel(e, hoje)),
          };
        }),
        equipe: (lido.equipe || []).map((p: any) => ({ nome: p.nome, setor: SETORES[p.setor] || p.setor, horas_dia: p.horas_dia })),
        link: linkApp(env, '/cronograma'),
      };
    }

    case 'concluir_etapa_cronograma': {
      const setor = String(args.setor || '');
      if (!SETORES[setor]) throw new Error('Setor inválido.');
      const r = await salvarCronograma(env, props, String(args.producao_id || ''), (c) => {
        const alvo = (c.etapas || []).filter((e: any) => e.setor === setor);
        if (!alvo.length) throw new Error(`Este serviço não tem etapa de ${SETORES[setor]} no cronograma.`);
        const abertas = alvo.filter((e: any) => (args.reabrir ? !!e.concluida_em : !e.concluida_em));
        if (!abertas.length) throw new Error(args.reabrir ? `A etapa de ${SETORES[setor]} não está concluída.` : `A etapa de ${SETORES[setor]} já está concluída.`);
        const e = abertas[0];
        if (args.reabrir) delete e.concluida_em; else e.concluida_em = new Date().toISOString();
        return `${args.reabrir ? 'Reabriu' : 'Concluiu'} a etapa de ${SETORES[setor]} pelo assistente de IA`;
      });
      return { success: true, servico: r.servico, cliente: r.cliente, etapas: (r.cronograma?.etapas || []).map((e: any) => etapaLegivel(e, hoje)) };
    }

    case 'atualizar_entrega': {
      const r = await salvarCronograma(env, props, String(args.producao_id || ''), (c) => {
        const e = { ...(c.entrega || {}) };
        if (args.situacao) {
          if (!SITUACOES_ENTREGA.includes(args.situacao)) throw new Error('Situação inválida.');
          e.situacao = args.situacao;
        }
        for (const k of ['embaladas', 'obra_liberada', 'saldo_recebido']) if (typeof args[k] === 'boolean') e[k] = args[k];
        c.entrega = e;
        return 'Entrega atualizada pelo assistente de IA';
      });
      return { success: true, servico: r.servico, cliente: r.cliente, entrega: r.cronograma?.entrega || {} };
    }

    default:
      throw new Error(`Ação de gestão desconhecida: ${acao}`);
  }
}
