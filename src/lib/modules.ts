export type ModuleId =
  | 'dashboard'
  | 'admin'
  | 'marketing'
  | 'management'
  | 'finance'
  | 'kitchen'
  | 'service'
  | 'schedules'
  | 'deliveries';

export interface RestaurantModuleDef {
  id: ModuleId;
  code: string;
  title: string;
  subtitle: string;
  status: 'live' | 'phase2' | 'phase3';
  features: string[];
}

export const RESTAURANT_MODULES: RestaurantModuleDef[] = [
  {
    id: 'dashboard',
    code: '01',
    title: 'Dashboard',
    subtitle: 'Visão geral do restaurante',
    status: 'live',
    features: [
      'Indicadores operacionais do dia em tempo real',
      'Checklists interativos de abertura e fechamento',
      'Pendências e tarefas por departamento',
      'Agenda de compromissos e vencimentos',
    ],
  },
  {
    id: 'admin',
    code: '02',
    title: 'Administração',
    subtitle: 'Documentos, fornecedores e rotinas',
    status: 'phase2',
    features: [
      'Cadastro centralizado de fornecedores e contatos',
      'Alertas de vencimento de alvarás, licenças e contratos',
      'Rotinas administrativas recorrentes (semanais e mensais)',
      'Histórico de arquivos e comprovantes',
    ],
  },
  {
    id: 'marketing',
    code: '03',
    title: 'Marketing',
    subtitle: 'Redes sociais, campanhas e avaliações',
    status: 'phase3',
    features: [
      'Calendário editorial de postagens e promoções',
      'Acompanhamento de avaliações (iFood, Google, Instagram)',
      'Controle de cupons e campanhas ativas',
      'Checklist de fotos e cardápio atualizado',
    ],
  },
  {
    id: 'management',
    code: '04',
    title: 'Gestão',
    subtitle: 'Equipe, indicadores, reuniões e processos',
    status: 'phase2',
    features: [
      'Delegação de tarefas com responsável e prazo',
      'Pautas e atas rápidas de reuniões com a equipe',
      'Indicadores de cumprimento de rotinas por setor',
      'Histórico auditável de atividades concluídas',
    ],
  },
  {
    id: 'finance',
    code: '05',
    title: 'Banco e Financeiro',
    subtitle: 'Pagamentos, recebimentos e obrigações',
    status: 'phase2',
    features: [
      'Planilha simples de contas a pagar e receber',
      'Alertas de boletos, impostos e folha de pagamento',
      'Fechamento de caixa diário descomplicado',
      'Conciliação rápida de repasses (iFood / maquininha)',
    ],
  },
  {
    id: 'kitchen',
    code: '06',
    title: 'Cozinha',
    subtitle: 'Produção, estoque, higiene e qualidade',
    status: 'phase2',
    features: [
      'Checklist diário de higiene, limpeza e temperatura',
      'Controle de estoque mínimo e lista de compras',
      'Rotinas de pré-preparo e validade de insumos',
      'Padrões de qualidade por marca da Dark Kitchen',
    ],
  },
  {
    id: 'service',
    code: '07',
    title: 'Atendimento',
    subtitle: 'Salão, pedidos, clientes e experiência',
    status: 'phase3',
    features: [
      'Checklist de abertura de salão e balcão',
      'Registro de ocorrências e feedback de clientes',
      'Padrão de tempo de resposta e pós-venda',
      'Acompanhamento de pedidos críticos',
    ],
  },
  {
    id: 'schedules',
    code: '08',
    title: 'Escalas e Equipe',
    subtitle: 'Horários, folgas, férias e turnos',
    status: 'phase2',
    features: [
      'Grade semanal de turnos por funcionário e setor',
      'Controle de folgas, férias e substituições',
      'Definição clara de responsabilidades por turno',
      'Envio rápido da escala semanal no WhatsApp',
    ],
  },
  {
    id: 'deliveries',
    code: '09',
    title: 'Entregas',
    subtitle: 'Pedidos, motoboys, mapa e fechamento',
    status: 'live',
    features: [
      'Central multi-canal (Saipos, iFood, Anota AI, 99Food)',
      'Fila de motoboys (#1 Ponta) + App PWA com GPS',
      'Rastreio ao vivo para loja e link para o cliente',
      'Fechamento automático por faixas de KM + CSV',
    ],
  },
];
