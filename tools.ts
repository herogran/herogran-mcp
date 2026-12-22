import { acaoMcp, type Env, type Props } from './base44';
import { gerarPdfOrcamento, brl, linkPdfProprio, type ResultadoPdf } from './pdf';
import { FERRAMENTAS_GESTAO, executarGestao } from './gestao';

// Ferramentas que o Claude/ChatGPT enxergam. Cada uma vira uma ação da função
// mcpHerogran no Base44, que aplica empresa, perfil e permissões.
// Consultas + criar negócio + criar/abrir projeto + preço manual de peça e cobrança à parte + recortes da produção.
// Nada de excluir, marcar ganho/perdido, desconto, usuários ou configurações.

interface Ferramenta {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean | string>;
  acao: string;
}

const data = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const leitura = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const criacao = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export const FERRAMENTAS: Ferramenta[] = [
  {
    name: 'minha_conta',
    title: 'Minha conta HEROGRAN',
    description: 'Mostra quem está conectado: usuário, perfil de acesso, marmoraria e o que esse perfil pode criar.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { ...leitura, title: 'Minha conta HEROGRAN' },
    acao: 'sessao',
  },
  {
    name: 'resumo_negociacoes',
    title: 'Resumo das negociações',
    description:
      'Conta as negociações da marmoraria: em aberto, ganhas e perdidas, com valor total de cada grupo, taxa de conversão e abertas por etapa do funil. ' +
      'Use para perguntas como "quantas negociações tenho em aberto?" ou "quantas ganhei este mês?". O período filtra pela data de criação da negociação.',
    inputSchema: {
      type: 'object',
      properties: {
        de: { ...data, description: 'Início do período (AAAA-MM-DD), opcional' },
        ate: { ...data, description: 'Fim do período (AAAA-MM-DD), opcional' },
        responsavel: { type: 'string', description: 'Nickname do vendedor responsável, opcional' },
      },
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'Resumo das negociações' },
    acao: 'resumo_negociacoes',
  },
  {
    name: 'listar_negociacoes',
    title: 'Listar negociações',
    description:
      'Lista negociações com cliente, valor, etapa, situação (aberto/ganho/perdido) e responsável, das mais novas para as mais antigas. ' +
      'Filtra por situação, texto (título ou cliente), etapa, responsável e período.',
    inputSchema: {
      type: 'object',
      properties: {
        situacao: { type: 'string', enum: ['aberto', 'ganho', 'perdido'] },
        busca: { type: 'string', description: 'Trecho do título ou do nome do cliente' },
        etapa: { type: 'string', description: 'Nome exato da etapa do funil' },
        responsavel: { type: 'string', description: 'Nickname do vendedor' },
        de: { ...data, description: 'Criadas a partir de (AAAA-MM-DD)' },
        ate: { ...data, description: 'Criadas até (AAAA-MM-DD)' },
        limite: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
      },
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'Listar negociações' },
    acao: 'listar_negociacoes',
  },
  {
    name: 'detalhar_negociacao',
    title: 'Detalhar negociação',
    description:
      'Mostra uma negociação completa: contato do cliente, descrição, observações, resumo do orçamento (ambientes e peças), ' +
      'projetos do HEROCAD e da Prancheta ligados a ela, e os links para abrir a negociação, o projeto 3D (CAD3D) e baixar o PDF do orçamento.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Id da negociação (vem de listar_negociacoes)' } },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'Detalhar negociação' },
    acao: 'detalhar_negociacao',
  },
  {
    name: 'gerar_pdf_orcamento',
    title: 'Gerar PDF e valor do orçamento',
    description:
      'Calcula o orçamento da negociação com a tabela da marmoraria, grava o valor na negociação e gera o PDF oficial do HEROGRAN ' +
      '(o mesmo do botão). Devolve o valor total e o link do PDF para baixar. Leva de 15 a 50 segundos. ' +
      'Já roda sozinho depois de adicionar_pecas_orcamento; use para gerar de novo ou para orçamentos montados no sistema.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Id da negociação' } },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { ...criacao, idempotentHint: true, title: 'Gerar PDF e valor do orçamento' },
    acao: 'gerar_pdf',
  },
  {
    name: 'criar_negocio',
    title: 'Criar negócio',
    description:
      'Cria uma negociação nova na primeira etapa do funil ativo, com o usuário conectado como responsável. ' +
      'Confirme os dados com o usuário antes de criar. Devolve o link da negociação e o link para montar o projeto 3D (CAD3D).',
    inputSchema: {
      type: 'object',
      properties: {
        titulo: { type: 'string', description: 'Ex.: "Cozinha - Ap. 302"' },
        cliente: { type: 'string', description: 'Nome do cliente' },
        telefone: { type: 'string' },
        email: { type: 'string' },
        valor: { type: 'number', description: 'Valor estimado em R$' },
        descricao: { type: 'string', description: 'Material e serviço' },
        categoria: { type: 'string', description: 'Tipo de trabalho' },
        prioridade: { type: 'string', enum: ['baixa', 'media', 'alta', 'urgente'] },
        prazo: { ...data, description: 'Data prevista (AAAA-MM-DD)' },
        observacoes: { type: 'string' },
      },
      required: ['titulo', 'cliente'],
      additionalProperties: false,
    },
    annotations: { ...criacao, title: 'Criar negócio' },
    acao: 'criar_negocio',
  },
  {
    name: 'criar_projeto_prancheta',
    title: 'Criar projeto na Prancheta Digital',
    description:
      'Cria um projeto em branco na Prancheta Digital, ligado a uma negociação (opcional), e devolve o link para desenhar. Confirme com o usuário antes.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string', description: 'Id da negociação, opcional' },
        nome: { type: 'string', description: 'Nome do projeto (padrão: título da negociação)' },
      },
      additionalProperties: false,
    },
    annotations: { ...criacao, title: 'Criar projeto na Prancheta Digital' },
    acao: 'criar_projeto_prancheta',
  },
  {
    name: 'abrir_herocad',
    title: 'Novo desenho no HEROCAD',
    description:
      'Gera o link que abre um desenho novo no HEROCAD já com o nome e a negociação ligados. ' +
      'O projeto é gravado quando o usuário desenha e salva no HEROCAD; nada é criado antes disso.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string', description: 'Id da negociação' },
        nome: { type: 'string', description: 'Nome do desenho (padrão: título da negociação)' },
      },
      required: ['negocio_id'],
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'Novo desenho no HEROCAD' },
    acao: 'link_herocad',
  },
  {
    name: 'abrir_cad3d',
    title: 'Abrir projeto 3D (CAD3D)',
    description: 'Devolve o link que abre o projeto 3D (CAD3D) do orçamento de uma negociação, para criar ou editar as peças.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Id da negociação' } },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'Abrir projeto 3D (CAD3D)' },
    acao: 'detalhar_negociacao',
  },
  {
    name: 'listar_materiais',
    title: 'Listar materiais',
    description:
      'Lista os materiais (granitos, mármores, quartzitos...) cadastrados na marmoraria. ' +
      'Use antes de adicionar peças ao orçamento: o material da peça precisa ser um destes nomes, escrito exatamente igual.',
    inputSchema: {
      type: 'object',
      properties: { busca: { type: 'string', description: 'Trecho do nome ou do tipo, opcional (ex.: "branco", "quartzito")' } },
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'Listar materiais' },
    acao: 'listar_materiais',
  },
  {
    name: 'listar_acabamentos',
    title: 'Listar acabamentos',
    description:
      'Lista os acabamentos de borda (reto, bisotado, boleado, meia cana, compostos e os personalizados da marmoraria). ' +
      'Use o id em saia.acabamento ou frontao.acabamento ao adicionar peças. O preço vem da tabela da marmoraria.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { ...leitura, title: 'Listar acabamentos' },
    acao: 'listar_acabamentos',
  },
  {
    name: 'ver_orcamento',
    title: 'Ver orçamento (CAD3D)',
    description: 'Mostra os orçamentos de uma negociação, com os ambientes e as peças já lançadas no projeto 3D (CAD3D).',
    inputSchema: {
      type: 'object',
      properties: { negocio_id: { type: 'string', description: 'Id da negociação' } },
      required: ['negocio_id'],
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'Ver orçamento (CAD3D)' },
    acao: 'ver_orcamento',
  },
  {
    name: 'definir_preco_manual',
    title: 'Definir preço manual de peça',
    description:
      'Altera à mão o preço de uma peça do orçamento (igual à aba Preços do HEROGRAN). ' +
      'Use ver_orcamento antes para pegar o nome exato da peça e do ambiente. ' +
      'Por item (valores POR UNIDADE, em reais): itens.material, itens.montagem, itens.saia, itens.fronton, itens.cantos, itens.outros; null em um item volta ele ao calculado. ' +
      'Ou valor_peca para o valor inteiro da peça por unidade. voltar_ao_calculado: true tira todo preço manual da peça. ' +
      'Antes de gravar, mostre o que vai mudar e peça confirmação. A resposta traz o novo total e o PDF.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string', description: 'Id da negociação' },
        peca: { type: 'string', description: 'Nome da peça, como aparece no ver_orcamento' },
        ambiente: { type: 'string', description: 'Ambiente da peça (obrigatório se houver duas peças com o mesmo nome)' },
        orcamento: { type: 'string', description: 'Nome do orçamento, opcional (padrão: o ativo)' },
        itens: {
          type: 'object',
          description: 'Valores manuais por unidade, em reais',
          properties: Object.fromEntries(['material', 'montagem', 'saia', 'fronton', 'cantos', 'outros'].map((k) => [k, { type: ['number', 'null'], minimum: 0 }])),
          additionalProperties: false,
        },
        valor_peca: { type: 'number', minimum: 0, description: 'Valor inteiro da peça por unidade, em reais' },
        voltar_ao_calculado: { type: 'boolean', description: 'true = tira o preço manual e volta ao cálculo do HEROGRAN' },
      },
      required: ['negocio_id', 'peca'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false, title: 'Definir preço manual de peça' },
    acao: 'definir_preco_manual',
  },
  {
    name: 'definir_cobranca_parte',
    title: 'Cobrança à parte de produto/serviço',
    description:
      'Define se um produto ou serviço do orçamento fica fora do total (igual à aba Cobrança à parte). ' +
      'forma: parte (cobrado à parte, com condicao e meio), direto (cliente compra direto, valor de referência), cortesia (não cobrado) ou total (volta a somar no total). ' +
      'condicao: À vista, 50% de entrada + 50% na entrega, Na entrega, 2× sem juros, 3× sem juros, 6× sem juros ou 10× sem juros. ' +
      'meio: Pix, Cartão de crédito, Cartão de débito, Boleto, Dinheiro ou Transferência. ' +
      'Use ver_orcamento para ver os itens. Peça confirmação antes de gravar.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string', description: 'Id da negociação' },
        item: { type: 'string', description: 'Nome do produto ou serviço no orçamento' },
        forma: { type: 'string', enum: ['parte', 'direto', 'cortesia', 'total'] },
        condicao: { type: 'string', description: 'Condição de pagamento (só para forma parte)' },
        meio: { type: 'string', description: 'Meio de pagamento (só para forma parte)' },
        orcamento: { type: 'string', description: 'Nome do orçamento, opcional (padrão: o ativo)' },
      },
      required: ['negocio_id', 'item', 'forma'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false, title: 'Cobrança à parte de produto/serviço' },
    acao: 'definir_cobranca_parte',
  },
  {
    name: 'definir_pagamento',
    title: 'Condição de pagamento do orçamento',
    description:
      'Monta o fluxo de pagamento do orçamento (igual à aba Pagamento do HEROGRAN): linhas de sinal, entrada e pagamento, cada uma com forma, valor e quando. ' +
      'Parcelas = várias linhas tipo pagamento com o mesmo valor (ex.: 4x de R$ 263,88 no Cartão = 4 linhas). ' +
      'A soma do fluxo deve bater com o valor total do orçamento (use ver_orcamento antes). Esse fluxo substitui o texto padrão no PDF. ' +
      'Mostre o resumo e peça confirmação antes de gravar.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string', description: 'Id da negociação' },
        fluxo: {
          type: 'array', minItems: 1, maxItems: 60,
          items: {
            type: 'object',
            properties: {
              tipo: { type: 'string', enum: ['sinal', 'entrada', 'pagamento'] },
              forma: { type: 'string', description: 'Forma de pagamento (ex.: Pix, Cartão de crédito, Boleto)' },
              valor: { type: 'number', minimum: 0 },
              quando: { type: 'string', description: 'Ex.: Na assinatura, Na medição, No término, ou uma data' },
            },
            required: ['tipo', 'valor'],
            additionalProperties: false,
          },
        },
        prazo_entrega: { type: 'string', description: 'Opcional' },
        validade: { type: 'string', description: 'Validade da proposta, opcional' },
        orcamento: { type: 'string', description: 'Nome do orçamento, opcional (padrão: o ativo)' },
      },
      required: ['negocio_id', 'fluxo'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false, title: 'Condição de pagamento do orçamento' },
    acao: 'definir_pagamento',
  },
  {
    name: 'adicionar_servico_orcamento',
    title: 'Serviço só neste orçamento',
    description:
      'Inclui um serviço com nome e valor livres somente neste orçamento (não entra no cadastro de serviços), igual à chave "Incluir somente neste orçamento". ' +
      'Peça confirmação antes de gravar.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string', description: 'Id da negociação' },
        nome: { type: 'string' },
        valor: { type: 'number', minimum: 0, description: 'Valor unitário em R$' },
        quantidade: { type: 'integer', minimum: 1, default: 1 },
        orcamento: { type: 'string', description: 'Nome do orçamento, opcional (padrão: o ativo)' },
      },
      required: ['negocio_id', 'nome', 'valor'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false, title: 'Serviço só neste orçamento' },
    acao: 'adicionar_servico_orcamento',
  },
  {
    name: 'ver_producao',
    title: 'Ver produção e recortes',
    description:
      'Mostra a produção de uma negociação ganha: ambientes, peças (tipo técnico e medidas), se a ficha técnica foi conferida e os recortes numerados ' +
      '(medida, eixo X e eixo Y em texto, como saem na OS) com as conferências automáticas (fora da peça, perto da borda, sobreposição). ' +
      'Use antes de adicionar_recorte ou ajustar_recorte para saber nomes das peças e números dos recortes.',
    inputSchema: {
      type: 'object',
      properties: { negocio_id: { type: 'string', description: 'Id da negociação' } },
      required: ['negocio_id'],
      additionalProperties: false,
    },
    annotations: { ...leitura, title: 'Ver produção e recortes' },
    acao: 'ver_producao',
  },
  {
    name: 'adicionar_recorte',
    title: 'Adicionar recorte na peça (produção)',
    description:
      'Inclui um recorte no detalhamento técnico de uma peça da produção. Tipos: cuba, torneira, valvula, lixeira, tomada, cooktop, passagem, encaixe, outro. ' +
      'Sem medida, usa a medida padrão do tipo; sem eixo, usa a posição padrão da tela (torneira alinhada à cuba e 6 cm atrás; tomada a 20 cm da direita e 10 do fundo; demais centralizados). ' +
      'Medidas em cm (converta metros/milímetros). x = 0 na lateral esquerda; y = 0 na frente. Pergunte só o que faltar. ' +
      'Antes de gravar, mostre um resumo curto e peça confirmação. A ficha da peça volta para "não conferida": avise que alguém precisa conferir na tela.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string', description: 'Id da negociação' },
        peca: { type: 'string', description: 'Nome da peça, como aparece no ver_producao' },
        ambiente: { type: 'string', description: 'Ambiente (obrigatório se houver peças com o mesmo nome)' },
        tipo: { type: 'string', enum: ['cuba', 'torneira', 'valvula', 'lixeira', 'tomada', 'cooktop', 'passagem', 'encaixe', 'outro'] },
        largura: { type: 'number', description: 'Recorte retangular: largura em cm (no comprimento da peça)' },
        profundidade: { type: 'number', description: 'Recorte retangular: profundidade em cm' },
        diametro: { type: 'number', description: 'Recorte redondo: diâmetro em cm (no lugar de largura/profundidade)' },
        nome: { type: 'string', description: 'Nome que sai na OS (opcional), ex.: "Cuba inox sob bancada"' },
        eixo_x: {
          type: 'object',
          description: 'Posição do eixo (centro) do recorte no comprimento da peça. Omitir mantém o padrão do HEROGRAN.',
          properties: {
            modo: { type: 'string', enum: ['borda', 'centro', 'alinhar'], description: 'borda = medida a partir de uma lateral; centro = centralizado; alinhar = mesmo eixo de outro recorte' },
            lado: { type: 'string', enum: ['esquerda', 'direita'], description: 'Só no modo borda' },
            distancia: { type: 'number', description: 'Só no modo borda: distância em cm' },
            ate: { type: 'string', enum: ['eixo', 'borda'], description: 'Só no modo borda: a distância vai até o eixo do recorte (padrão) ou até a borda dele' },
            recorte: { type: 'number', description: 'Só no modo alinhar: número do outro recorte' },
            deslocamento: { type: 'number', description: 'Centro/alinhar: deslocamento em cm (opcional)' },
          },
          required: ['modo'],
          additionalProperties: false,
        },
        eixo_y: {
          type: 'object',
          description: 'Posição do eixo (centro) do recorte na profundidade da peça (frente → fundo). Omitir mantém o padrão do HEROGRAN.',
          properties: {
            modo: { type: 'string', enum: ['borda', 'centro', 'alinhar', 'atras'], description: 'borda = medida a partir da frente ou do fundo (parede); centro; alinhar = mesmo eixo de outro recorte; atras = atrás de outro recorte (ex.: torneira atrás da cuba)' },
            lado: { type: 'string', enum: ['frente', 'fundo'], description: 'Só no modo borda' },
            distancia: { type: 'number', description: 'Modo borda: distância em cm. Modo atras: cm entre a borda de trás do outro recorte e o eixo deste' },
            ate: { type: 'string', enum: ['eixo', 'borda'], description: 'Só no modo borda: até o eixo do recorte (padrão) ou até a borda dele' },
            recorte: { type: 'number', description: 'Modos alinhar/atras: número do outro recorte' },
            deslocamento: { type: 'number', description: 'Centro/alinhar: deslocamento em cm (opcional)' },
          },
          required: ['modo'],
          additionalProperties: false,
        },
      },
      required: ['negocio_id', 'peca', 'tipo'],
      additionalProperties: false,
    },
    annotations: { ...criacao, title: 'Adicionar recorte na peça (produção)' },
    acao: 'adicionar_recorte',
  },
  {
    name: 'ajustar_recorte',
    title: 'Ajustar recorte da peça (produção)',
    description:
      'Muda medida, nome ou eixo de um recorte já existente, pelo número dele (ver_producao). Só manda o que muda; o resto continua igual. ' +
      'Medidas em cm. Antes de gravar, mostre o antes e o depois e peça confirmação. A ficha da peça volta para "não conferida".',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string', description: 'Id da negociação' },
        peca: { type: 'string', description: 'Nome da peça, como aparece no ver_producao' },
        ambiente: { type: 'string', description: 'Ambiente (obrigatório se houver peças com o mesmo nome)' },
        recorte: { type: 'number', description: 'Número do recorte (ver_producao)' },
        largura: { type: 'number', description: 'Recorte retangular: largura em cm (no comprimento da peça)' },
        profundidade: { type: 'number', description: 'Recorte retangular: profundidade em cm' },
        diametro: { type: 'number', description: 'Recorte redondo: diâmetro em cm (no lugar de largura/profundidade)' },
        nome: { type: 'string', description: 'Nome que sai na OS (opcional), ex.: "Cuba inox sob bancada"' },
        eixo_x: {
          type: 'object',
          description: 'Posição do eixo (centro) do recorte no comprimento da peça. Omitir mantém o padrão do HEROGRAN.',
          properties: {
            modo: { type: 'string', enum: ['borda', 'centro', 'alinhar'], description: 'borda = medida a partir de uma lateral; centro = centralizado; alinhar = mesmo eixo de outro recorte' },
            lado: { type: 'string', enum: ['esquerda', 'direita'], description: 'Só no modo borda' },
            distancia: { type: 'number', description: 'Só no modo borda: distância em cm' },
            ate: { type: 'string', enum: ['eixo', 'borda'], description: 'Só no modo borda: a distância vai até o eixo do recorte (padrão) ou até a borda dele' },
            recorte: { type: 'number', description: 'Só no modo alinhar: número do outro recorte' },
            deslocamento: { type: 'number', description: 'Centro/alinhar: deslocamento em cm (opcional)' },
          },
          required: ['modo'],
          additionalProperties: false,
        },
        eixo_y: {
          type: 'object',
          description: 'Posição do eixo (centro) do recorte na profundidade da peça (frente → fundo). Omitir mantém o padrão do HEROGRAN.',
          properties: {
            modo: { type: 'string', enum: ['borda', 'centro', 'alinhar', 'atras'], description: 'borda = medida a partir da frente ou do fundo (parede); centro; alinhar = mesmo eixo de outro recorte; atras = atrás de outro recorte (ex.: torneira atrás da cuba)' },
            lado: { type: 'string', enum: ['frente', 'fundo'], description: 'Só no modo borda' },
            distancia: { type: 'number', description: 'Modo borda: distância em cm. Modo atras: cm entre a borda de trás do outro recorte e o eixo deste' },
            ate: { type: 'string', enum: ['eixo', 'borda'], description: 'Só no modo borda: até o eixo do recorte (padrão) ou até a borda dele' },
            recorte: { type: 'number', description: 'Modos alinhar/atras: número do outro recorte' },
            deslocamento: { type: 'number', description: 'Centro/alinhar: deslocamento em cm (opcional)' },
          },
          required: ['modo'],
          additionalProperties: false,
        },
      },
      required: ['negocio_id', 'peca', 'recorte'],
      additionalProperties: false,
    },
    annotations: { ...criacao, idempotentHint: true, title: 'Ajustar recorte da peça (produção)' },
    acao: 'ajustar_recorte',
  },
  {
    name: 'duplicar_peca',
    title: 'Duplicar peça do orçamento',
    description: 'Cria uma cópia idêntica de uma peça do orçamento, logo depois da original. Use ver_orcamento para ver os nomes. Peça confirmação antes.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string', description: 'Id da negociação' },
        peca: { type: 'string', description: 'Nome da peça' },
        ambiente: { type: 'string', description: 'Nome do ambiente (obrigatório se houver peças com o mesmo nome)' },
        orcamento: { type: 'string', description: 'Nome do orçamento, opcional (padrão: o ativo)' },
      },
      required: ['negocio_id', 'peca'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false, title: 'Duplicar peça do orçamento' },
    acao: 'duplicar_peca',
  },
  {
    name: 'adicionar_pecas_orcamento',
    title: 'Adicionar peças ao orçamento (CAD3D)',
    description:
      'Lança peças no orçamento 3D (CAD3D) de uma negociação, no mesmo formato do editor do HEROGRAN. ' +
      'Pergunte SÓ o que faltar, uma coisa de cada vez, seguindo as etapas do CAD3D para o tipo da peça: ' +
      'todos: tipo, medidas (largura e profundidade; no nicho, largura e altura), quantidade e material. ' +
      'Bancada, Cooktop, Ilha, Pia, Lavatório e Tanque: frontão (altura e lados) e saia (montagem 45/topo/engrossado/simples, altura, lados e acabamento da borda); ' +
      'pé (fechado, aberto ou com vira) só se a saia for 45. Pia e Tanque: guarnição. ' +
      'Lavatório: tipo da cuba. Pia e Tanque NÃO têm escolha de cuba (sempre embutida): nunca pergunte cuba para eles. ' +
      'Nicho: profundidade e moldura. Soleira, Peitoril, Filete e Outro: só medidas, quantidade e material. ' +
      'Não pergunte o que o usuário já disse. Se ele não falar o acabamento da borda, use reto sem perguntar. ' +
      'Material: use listar_materiais; se houver mais de um nome parecido (ex.: "Verde Ubatuba" e "Verde Ubatuba 2"), use o nome idêntico ao que o usuário falou, e só pergunte se nenhum for idêntico. ' +
      'Medidas sempre em centímetros: converta se o usuário falar em metros ou milímetros. ' +
      'Antes de gravar, mostre um resumo curto e peça confirmação. ' +
      'Depois de gravar, o HEROGRAN calcula sozinho: a resposta já traz o valor total e o link do PDF oficial. Entregue os dois ao usuário.',
    inputSchema: {
      type: 'object',
      properties: {
        negocio_id: { type: 'string', description: 'Id da negociação' },
        ambiente: { type: 'string', description: 'Nome do ambiente; se não existir, é criado' },
        orcamento: { type: 'string', description: 'Nome do orçamento, opcional (padrão: o orçamento ativo; um nome novo cria outro orçamento)' },
        pecas: {
          type: 'array',
          minItems: 1,
          maxItems: 30,
          items: {
            type: 'object',
            properties: {
              tipo: { type: 'string', enum: ['Pia', 'Lavatório', 'Tanque', 'Nicho', 'Bancada', 'Cooktop', 'Ilha', 'Peitoril', 'Soleira', 'Filete', 'Outro'] },
              nome: { type: 'string', description: 'Opcional; padrão: o tipo' },
              largura_cm: { type: 'number', exclusiveMinimum: 0 },
              profundidade_cm: { type: 'number', exclusiveMinimum: 0, description: 'Profundidade da peça (no nicho: a altura)' },
              quantidade: { type: 'integer', minimum: 1, default: 1 },
              material: { type: 'string', description: 'Nome exato de listar_materiais' },
              frontao: {
                type: 'object',
                properties: {
                  altura_cm: { type: 'number', minimum: 0 },
                  lados: { type: 'array', items: { type: 'string', enum: ['atras', 'esquerda', 'direita'] } },
                  acabamento: { type: 'string', description: 'Id do acabamento (de listar_acabamentos), opcional' },
                },
                additionalProperties: false,
              },
              saia: {
                type: 'object',
                properties: {
                  montagem: {
                    type: 'string',
                    enum: ['45', 'topo', 'engrossado', 'simples'],
                    description: '45 = saia em 45 graus (padrão); topo = saia de topo, sobe acima do tampo; engrossado = peça reta colada embaixo (use guarnicao.largura_cm); simples = tampo cru, sem saia',
                  },
                  altura_cm: { type: 'number', minimum: 0 },
                  lados: { type: 'array', items: { type: 'string', enum: ['frente', 'esquerda', 'direita'] } },
                  acabamento: { type: 'string', description: 'Id do acabamento da borda (de listar_acabamentos), ex.: reto, bisotado, boleado, meia_cana' },
                  transpasse_cm: { type: 'number', minimum: 0, description: 'Só na montagem topo: quanto a saia sobe acima do tampo (padrão 2)' },
                },
                additionalProperties: false,
              },
              guarnicao: {
                type: 'object',
                description: 'Só em Pia e Tanque (ou na saia engrossada)',
                properties: {
                  largura_cm: { type: 'number', minimum: 0 },
                  lados: { type: 'array', items: { type: 'string', enum: ['frente', 'esquerda', 'direita'] } },
                },
                additionalProperties: false,
              },
              cuba: {
                type: 'object',
                description: 'Só no Lavatório (pia e tanque ficam sempre com cuba embutida; não pergunte)',
                properties: {
                  tipo: {
                    type: 'string',
                    enum: ['embitida', 'sobresposta', 'semi-encaixada', 'esculpida-reta', 'esculpida-reta-bandeja', 'esculpida-rampa', 'esculpida-rampa-bandeja'],
                    description: 'embitida = embutida (padrão); esculpida-* só em lavatório',
                  },
                  largura_cm: { type: 'number', minimum: 0 },
                  profundidade_cm: { type: 'number', minimum: 0 },
                },
                additionalProperties: false,
              },
              pe: {
                type: 'object',
                description: 'Pé da bancada. Só em Pia, Tanque, Lavatório, Bancada, Cooktop e Ilha, com saia em 45 graus',
                properties: {
                  tipo: { type: 'string', enum: ['fechado', 'aberto', 'vira'], description: 'fechado, aberto ou vira (pé com vira)' },
                  altura_cm: { type: 'number', minimum: 0, description: 'Altura do pé (padrão 75)' },
                  lados: { type: 'array', minItems: 1, items: { type: 'string', enum: ['esquerda', 'frente', 'direita'] } },
                  vira_cm: { type: 'number', minimum: 0, description: 'Só no pé com vira: tamanho da vira (padrão 5)' },
                  abas: { type: 'boolean', description: 'Pé aberto/vira com abas laterais (padrão sim)' },
                },
                required: ['tipo', 'lados'],
                additionalProperties: false,
              },
              nicho: {
                type: 'object',
                description: 'Só para Nicho',
                properties: { profundidade_cm: { type: 'number', minimum: 0 }, moldura_cm: { type: 'number', minimum: 0 } },
                additionalProperties: false,
              },
            },
            required: ['tipo', 'largura_cm', 'profundidade_cm', 'material'],
            additionalProperties: false,
          },
        },
      },
      required: ['negocio_id', 'ambiente', 'pecas'],
      additionalProperties: false,
    },
    annotations: { ...criacao, title: 'Adicionar peças ao orçamento (CAD3D)' },
    acao: 'adicionar_pecas_orcamento',
  },
  ...FERRAMENTAS_GESTAO,
];

/** Troca caminhos relativos ("/negocio/123") por links completos do app, em qualquer profundidade */
function linksAbsolutos(valor: unknown, base: string, emLink = false): unknown {
  if (typeof valor === 'string') return emLink && valor.startsWith('/') && !valor.startsWith('//') ? base + valor : valor;
  if (Array.isArray(valor)) return valor.map((v) => linksAbsolutos(v, base, emLink));
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(
      Object.entries(valor).map(([k, v]) => [k, linksAbsolutos(v, base, emLink || k.startsWith('link'))]),
    );
  }
  return valor;
}

function resumoPdf(p: ResultadoPdf, env: Env, origem: string) {
  if (!p.ok) return { pdf_gerado: false, motivo: p.erro };
  return {
    pdf_gerado: true,
    valor_total: brl(p.total),
    pdf: linkPdfProprio(p.pdf_url, env, origem),
    orcamento_no_pdf: p.orcamento_no_pdf,
    valor_do_orcamento_no_pdf: brl(p.total_orcamento_no_pdf),
    ...(p.orcamentos && p.orcamentos.length > 1 ? { orcamentos: p.orcamentos.map((o) => ({ nome: o.nome, valor: brl(o.total) })) } : {}),
  };
}

export async function executarFerramenta(env: Env, props: Props, nome: string, args: Record<string, unknown>, origem = '') {
  const f = FERRAMENTAS.find((x) => x.name === nome);
  if (!f) throw new Error(`Ferramenta desconhecida: ${nome}`);
  const base = env.APP_URL.replace(/\/$/, '');

  // Financeiro, conciliação, nota fiscal e cronograma: funções do próprio app
  if (FERRAMENTAS_GESTAO.some((g) => g.name === nome)) return executarGestao(env, props, f.acao, args);

  // PDF + valor pelo próprio HEROGRAN (navegador na nuvem)
  if (f.acao === 'gerar_pdf') {
    const id = String(args.id || '');
    const d = linksAbsolutos(await acaoMcp(env, props, 'detalhar_negociacao', { id }), base) as any; // confere empresa e acesso
    const p = await gerarPdfOrcamento(env, props, id);
    return { negociacao: d.titulo, cliente: d.cliente, ...resumoPdf(p, env, origem), link_negociacao: d.links?.negociacao };
  }

  const r = linksAbsolutos(await acaoMcp(env, props, f.acao, args), base) as any;

  // Tudo automático: depois de lançar as peças, já calcula, grava o valor e gera o PDF
  if (['adicionar_pecas_orcamento', 'definir_preco_manual', 'definir_cobranca_parte', 'definir_pagamento', 'adicionar_servico_orcamento', 'duplicar_peca'].includes(nome) && r?.success) {
    const p = await gerarPdfOrcamento(env, props, String(args.negocio_id || ''));
    const { aviso, ...resto } = r;
    return { ...resto, ...resumoPdf(p, env, origem), ...(p.ok || !aviso ? {} : { aviso }) };
  }

  // Ferramentas que reaproveitam detalhar_negociacao devolvem só o que interessa
  if (nome === 'abrir_cad3d') {
    return { negociacao: r.titulo, cliente: r.cliente, projeto: r.projeto_orcamento, link: r.links?.projeto_cad3d };
  }
  return r;
}
