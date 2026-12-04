'use strict';
// Cria o catálogo inicial da Academia como RASCUNHO (sem vídeos nem prova), para você completar e publicar.
// Seguro rodar de novo: não duplica cursos. Uso: node scripts/seed-demo.js
const { db } = require('../lib/db');

// [título, categoria, nível, preço, cor1, cor2, texto da capa, modalidade, tópicos]
const C = [
  // Interpretação de normas
  ['Interpretação da ISO 9001:2015', 'Normas ISO', 'Iniciante', 'US$ 25', '#3662A8', '#5B84C4', 'ISO 9001', 'async', ['Família ISO e estrutura de alto nível', 'Contexto e liderança (cláusulas 4 e 5)', 'Planejamento: riscos e oportunidades (cláusula 6)', 'Apoio e operação (cláusulas 7 e 8)', 'Avaliação do desempenho e melhoria (cláusulas 9 e 10)']],
  ['Interpretação da ISO 14001:2015', 'Normas ISO', 'Iniciante', 'US$ 25', '#43A94B', '#7BC77F', 'ISO 14001', 'async', ['Estrutura comum às normas', 'Contexto e partes interessadas', 'Aspectos e impactos ambientais', 'Requisitos legais e objetivos', 'Preparação e resposta a emergências']],
  ['Interpretação da ISO 45001:2018', 'Normas ISO', 'Iniciante', 'US$ 25', '#CC2B4B', '#E0647C', 'ISO 45001', 'async', ['Estrutura e contexto', 'Perigos e riscos ocupacionais', 'Participação e consulta dos trabalhadores', 'Controles operacionais', 'Investigação de incidentes e melhoria']],
  ['Interpretação da ISO 22000:2018', 'Normas ISO', 'Intermediário', '', '#009C96', '#4DBDB8', 'ISO 22000', 'async', ['Segurança de alimentos: conceitos', 'Programas de pré-requisitos', 'Análise de perigos e controles', 'Operação e rastreabilidade', 'Verificação e melhoria']],
  ['Interpretação da ISO/IEC 27001:2022', 'Normas ISO', 'Intermediário', '', '#9054A0', '#B287BE', 'ISO 27001', 'async', ['Segurança da informação: conceitos', 'Contexto, liderança e escopo', 'Avaliação e tratamento de riscos', 'Controles do Anexo A', 'Auditoria interna e melhoria']],
  ['Interpretação da ISO 31000:2018 (Gestão de Riscos)', 'Normas ISO', 'Intermediário', '', '#505763', '#7A828E', 'ISO 31000', 'async', ['Princípios da gestão de riscos', 'Estrutura de gestão de riscos', 'Processo: identificar, analisar e avaliar', 'Tratamento, monitoramento e comunicação', 'Integração na organização']],
  ['Interpretação da ISO 50001:2018 (Energia)', 'Normas ISO', 'Intermediário', '', '#F79700', '#FAB84D', 'ISO 50001', 'async', ['Gestão de energia: conceitos', 'Revisão energética e linha de base', 'Indicadores de desempenho energético', 'Planejamento e controle operacional', 'Melhoria contínua']],
  ['Interpretação da ISO 37001:2016 (Antissuborno)', 'Normas ISO', 'Intermediário', '', '#0B0BF8', '#5555FA', 'ISO 37001', 'async', ['Riscos de suborno e contexto', 'Liderança e política antissuborno', 'Due diligence e controles', 'Canais de denúncia e investigação', 'Monitoramento e melhoria']],
  ['Interpretação da ISO 18788:2015 (Segurança Privada)', 'Normas ISO', 'Avançado', '', '#033A8C', '#3F6BB5', 'ISO 18788', 'async', ['Operações de segurança privada', 'Direitos humanos e uso da força', 'Gestão de riscos operacionais', 'Pessoal, treinamento e equipamento', 'Auditoria e melhoria']],
  ['Interpretação da ISO/IEC 20000-1:2018 (Serviços de TI)', 'Normas ISO', 'Intermediário', '', '#0563C1', '#4A90D9', 'ISO 20000-1', 'async', ['Sistema de gestão de serviços de TI', 'Catálogo e níveis de serviço', 'Incidentes, problemas e mudanças', 'Continuidade e segurança do serviço', 'Avaliação e melhoria']],
  ['Interpretação da ISO/IEC 15408 (Common Criteria)', 'Normas ISO', 'Avançado', '', '#07829F', '#4DADC3', 'ISO/IEC 15408', 'async', ['Parte 1: introdução e modelo geral', 'Parte 2: componentes funcionais de segurança', 'Parte 3: componentes de garantia', 'ISO/IEC 18045: metodologia de avaliação', 'Planejamento de uma avaliação']],
  ['Interpretação da ISO 29993:2017 (Serviços de Aprendizagem)', 'Normas ISO', 'Intermediário', '', '#0563C1', '#4A90D9', 'ISO 29993', 'async', ['Serviços de aprendizagem fora da educação formal', 'Necessidades do aprendiz', 'Projeto e prestação do serviço', 'Avaliação da aprendizagem', 'Melhoria do serviço']],
  ['Interpretação da ISO 21001:2018 (Organizações Educacionais)', 'Normas ISO', 'Intermediário', '', '#4F0A5E', '#85508F', 'ISO 21001', 'async', ['Organizações educacionais e aprendizes', 'Contexto e liderança', 'Planejamento e apoio', 'Operação educacional', 'Avaliação e melhoria']],
  ['Interpretação da ISO 41001:2018 (Gestão de Instalações)', 'Normas ISO', 'Intermediário', '', '#3B9B38', '#74BE70', 'ISO 41001', 'async', ['Gestão de instalações: conceitos', 'Planejamento e critérios', 'Operação e manutenção', 'Desempenho e indicadores', 'Melhoria']],
  ['Interpretação da ISO 26000 (Responsabilidade Social)', 'Normas ISO', 'Iniciante', '', '#7A0A21', '#A8485B', 'ISO 26000', 'async', ['Princípios da responsabilidade social', 'Os sete temas centrais', 'Governança e direitos humanos', 'Práticas de trabalho e meio ambiente', 'Integração e comunicação']],
  ['Interpretação da ISO 13485:2016 (Dispositivos Médicos)', 'Normas ISO', 'Avançado', '', '#BE8F6D', '#D3B49B', 'ISO 13485', 'async', ['Dispositivos médicos: contexto regulatório', 'Sistema de gestão da qualidade', 'Projeto e desenvolvimento', 'Rastreabilidade e esterilização', 'Pós-mercado e ações corretivas']],
  ['Interpretação da ISO 55001:2014 (Gestão de Ativos)', 'Normas ISO', 'Avançado', '', '#8A2E08', '#B96A47', 'ISO 55001', 'async', ['Gestão de ativos: conceitos', 'Contexto e liderança', 'Planejamento e objetivos de ativos', 'Ciclo de vida do ativo', 'Avaliação e melhoria']],
  ['Interpretação da BS EN 13549:2001 (Serviços de Limpeza)', 'Normas', 'Iniciante', '', '#F76B0F', '#FA9A56', 'BS EN 13549', 'async', ['Serviços de limpeza: requisitos básicos', 'Medição da qualidade', 'Amostragem e inspeção', 'Níveis de qualidade', 'Relatório de resultados']],
  ['HACCP: Análise de Perigos e Pontos Críticos de Controle', 'Segurança de alimentos', 'Intermediário', '', '#B8860B', '#DAA520', 'HACCP', 'async', ['Os 7 princípios do HACCP', 'Equipe e descrição do produto', 'Análise de perigos', 'Pontos críticos e limites', 'Monitoramento, verificação e registros']],
  // Auditoria
  ['Auditor Interno ISO 9001, 14001 e 45001', 'Auditoria', 'Intermediário', 'US$ 100', '#14532D', '#1E7A44', 'Auditor Interno', 'hybrid', ['Princípios da auditoria', 'Programa e plano de auditoria', 'Coleta de evidências', 'Redação de não conformidades', 'Relatório e verificação de ações corretivas']],
  ['Auditor Líder: ISO 19011 e ISO/IEC 17021-1', 'Auditoria', 'Avançado', 'US$ 150', '#1F2937', '#4B5563', 'Auditor Líder', 'hybrid', ['Papel do auditor líder', 'Gestão do programa de auditoria', 'Competência e avaliação de auditores', 'Condução da auditoria de certificação', 'Relatório, decisão e acompanhamento']],
  // Saúde
  ['Ética e Deontologia Profissional em Saúde', 'Saúde', 'Iniciante', 'Kz 35.000', '#9A3412', '#C2540F', 'Ética em Saúde', 'async', ['Ética, moral e deontologia', 'Princípios da bioética', 'Sigilo e privacidade do paciente', 'Consentimento informado', 'Análise de dilemas éticos']],
  ['Ética em Enfermagem: Fundamentos e Casos', 'Saúde', 'Intermediário', 'Kz 35.000', '#134E4A', '#0F766E', 'Ética em Enfermagem', 'async', ['O código de ética da profissão', 'Direitos e deveres', 'Cuidado centrado no paciente', 'Erros, notificação e responsabilidade', 'Estudos de caso']],
];
let n = 0;
for (const [title, cat, level, price, c1, c2, label, mod, lessons] of C) {
  if (db.prepare('SELECT 1 FROM courses WHERE title=?').get(title)) continue;
  const id = db.prepare('INSERT INTO courses(title,category,level,price_text,color1,color2,cover_label,modality,published) VALUES(?,?,?,?,?,?,?,?,0)').run(title, cat, level, price, c1, c2, label, mod).lastInsertRowid;
  lessons.forEach((l, i) => db.prepare('INSERT INTO lessons(course_id,position,title) VALUES(?,?,?)').run(id, i + 1, l));
  n++;
}
console.log(`${n} cursos criados como rascunho (total no catálogo: ${db.prepare('SELECT COUNT(*) n FROM courses').get().n}). Abra o painel, complete cada curso e publique.`);
