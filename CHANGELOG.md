# Changelog

## 1.1.3

- Cards de ataque exibem fórmulas de dano legíveis, preservando o cálculo, os dados expansíveis e os controles de aplicação.
- O Motor Universal aceita passivas configuradas para impedir a entrada em Morrendo uma vez por combate, como o Instinto de Sobrevivência de Bestialização II.

## 1.1.2 — 2026-12-16

### Motor Universal

- Habilidades narrativas podem consumir ações e recursos, registrar usos e recargas e publicar a descrição sem efeitos automatizados. As configurações de uso podem ser preservadas ao remover o último efeito.
- O cadastro de reações a ataques fica acessível em **Cadastrar novo efeito**.
- Natureza da ativação e classificação da interação passaram a campos independentes. Cadastros antigos continuam sendo interpretados e magias Friendly permanecem fora da oferta automática de contramágica.
- Modalidades selecionadas por pré-requisitos podem aparecer sob um único botão. Modificadores temporários podem alterar atributos efetivos e categorias de ação conforme o cadastro.

### Combate e fichas

- Ataques naturais podem ser vinculados a traços de espécie, usam o fluxo de ataque básico e podem ser adicionados aos favoritos. A progressão de dados e a defesa natural usam os atributos efetivos.
- Esquiva e Bloqueio na ficha usam o mesmo cálculo das rolagens. Os cards mostram as fórmulas numéricas usadas, inclusive o dano garantido.
- O seletor prioriza alvos marcados elegíveis e inclui tokens visíveis na cena sem conceder acesso à ficha do alvo.
- O cadeado identifica controles bloqueados com cursor e tooltip próprios. Cartões de Descanso Curto e Intensivo preservam os nomes dos Fluxos em painéis estreitos.

## 1.1.1 — 2026-12-06

### Fichas e usabilidade

- Posicionamento e zoom do retrato, com prévia e restauração.
- Memória de abas por usuário e ficha. Reordenação de Skills e Técnicas por arraste ou com Alt e as setas.
- Cadeado para a edição estrutural da ficha, navegação centralizada e indicadores de ação coerentes com a economia de combate.
- Janela privada de reação com identificação da conjuração, perícias contestadas, regra de desempate e custo da Reação.

### Motor Universal e combate

- Modificadores de kits selecionáveis em cada teste, com suporte a opções independentes no mesmo kit.
- Testes encadeados com DT definida pelo mestre e escolhas privadas de acordo com o resultado.
- Interrupção de magias antes da aplicação dos efeitos, com filtros de disposição, alcance, natureza da ativação e disponibilidade da Reação. Funciona em combates globais e vinculados à cena.
- Quando uma magia é anulada, o conjurador paga a ação e os recursos comprometidos. A conjuração prossegue quando o jogador ignora a oferta ou perde a disputa.
- Nomenclatura **Descanso Intensivo** e uso da recuperação nativa de Fluxos Extras quando a ficha está configurada para esse descanso.

### Limitações conhecidas

- A interrupção automática depende de tokens em uma cena de combate e da identificação da habilidade como magia. Para cadastros sem origem mágica explícita, configure **Natureza da ativação → Magia**. Habilidades Friendly e criaturas com disposição neutra ficam fora da oferta automática.
- O mestre ativo inicia as etapas que exigem DT do mestre, administra limites narrativos e entrega informações reservadas. Os efeitos residuais de uma anulação parcial são resolvidos pelo mestre.
- Nas rotas legadas, avançar o turno entre a aplicação do efeito e a gravação final da ação pode impedir o registro da ação anterior.

## 1.1.0 — 2026-12-04

### Motor Universal

- Cadastro de efeitos em janela independente, nos modos Simples e Avançado, com prévia e intercâmbio validado de habilidades em JSON.
- Múltiplas ativações, gatilhos opcionais, condições, acúmulo, durações independentes, resultados por alvo ou golpe e ramificações conforme testes e defesas.
- Proteções combináveis por tipo, família e origem do dano, incluindo passivas de classes, espécies, equipamentos e outras habilidades.
- Invocações com configuração de ações independentes ou compartilhadas, manutenção, concentração e registro de ferimentos efetivos em vínculos configurados.
- Vínculos persistentes com marcação, distância, penalidades condicionais, retaliações e limites compartilhados. A Visão Geral mostra os vínculos relevantes para a ficha.
- Deslocamentos especiais, percursos com colisão e alcance acumulado, ataques sequenciais, reações contra ataques e redirecionamento.
- Persistência dos resultados e recuperação de ativações interrompidas, com coordenação de gravações entre clientes.

### Combate e interface

- Janelas privadas para decisões de defesa e ativações opcionais, com fluxo manual para mesas sem mapa.
- Cards compactos com fórmula e total em caixas nativas do Foundry, detalhes de dados expansíveis e agrupamento de resistências e efeitos no card de ativação.
- Saldos de recursos e valores efetivamente alterados ficam na ficha. Os cards mostram os resultados das rolagens e os destinos dos efeitos.
- Sustentação de auras cobrada no turno do conjurador, com recibo persistente para impedir cobrança repetida. A periodicidade dos efeitos sobre aliados segue os turnos dos próprios alvos.
- Reutilização da compilação de passivas para evitar trabalho repetido na ficha.

### Atualização

- Mantém o identificador `multiverso-rpg` e os formatos legados de habilidades. O manifesto estável distribui o pacote de cada versão oficial.
- Compatível com Foundry VTT 14, com validação concentrada no Build 369. Faça backup do mundo antes de atualizar.

## 1.0.20

Versão estável anterior. Consulte o [histórico de releases](https://github.com/H0p1nh0/multiverso-rpg/releases/tag/v1.0.20) e as [notas da versão](ATUALIZACAO-v1.0.20.txt).
