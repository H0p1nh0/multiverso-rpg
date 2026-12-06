# Multiverso RPG

[![Foundry VTT 14](https://img.shields.io/badge/Foundry%20VTT-14%20%7C%20Build%20369-9a6b2e)](https://foundryvtt.com/releases/14.369)
[![Release no GitHub](https://img.shields.io/github/v/release/H0p1nh0/multiverso-rpg)](https://github.com/H0p1nh0/multiverso-rpg/releases/latest)

O Multiverso RPG é um sistema de RPG de mesa para Foundry Virtual Tabletop com fichas em português brasileiro. A mesa pode cadastrar Skills, Técnicas e outros efeitos combinando ações, custos, alvos, testes e consequências. O Motor Universal usa o mesmo modelo de dados nos editores Simples e Avançado e aceita importação e exportação de habilidades em JSON.

## Funcionalidades

| Área | O que está disponível |
| --- | --- |
| Fichas | Personagens e criaturas, atributos, perícias, Vida (PV), Mana (PM), Stamina (STA), Sanidade (SAN) e Fluxo personalizado. |
| Progressão | Classes, subclasses, espécies, suas habilidades associadas, vantagens e desvantagens. |
| Inventário | Equipamentos, armas, itens consumíveis, cargas e recargas, com efeitos vinculados ao equipamento. |
| Habilidades | Skills, Técnicas e Motor Universal com múltiplas ativações, condições, gatilhos, fórmulas e resultados por alvo ou golpe. |
| Combate | Iniciativa, economia de ações, ataques, testes contestados, resistências, defesas, reações e proteções por tipo, família e origem do dano. |
| Efeitos no mapa | Áreas persistentes, sustentação, invocações, vínculos entre criaturas e deslocamentos especiais com validação de percurso quando configurada. |
| Chat | Cards de ativação com fórmulas e resultados expansíveis, além de controles de aplicação de dano e janelas privadas para decisões elegíveis. |
| Ferramentas do mestre | Gestão de grupos e diários, visão de efeitos ativos, diagnóstico de habilidades e etapas narrativas com decisão manual. |

Para cadastrar um efeito, abra a aba **Efeitos** de uma habilidade e escolha **Cadastrar novo efeito**. Por exemplo, selecione **Causar dano**, use **Alvos marcados**, escolha o tipo **fogo** e informe o valor **6**. Confira a prévia antes de salvar. Use o modo Avançado para configurar gatilhos e encadear resultados.

![Janela de exemplo com a prévia de um efeito de dano no modo Simples](docs/editor-de-efeitos.png)

## Novidades da versão 1.1.1

- Ajuste de posição e zoom do retrato, memória das abas por usuário e ficha, reordenação de Skills e Técnicas e cadeado de edição. A barra de navegação fica centralizada e os indicadores de combate refletem a disponibilidade das ações.
- Modificadores opcionais de kits, testes encadeados com DT definida pelo mestre e escolhas privadas condicionadas ao resultado.
- Janelas privadas para reações a conjurações elegíveis. O sistema verifica oposição, alcance, disponibilidade de Reação e a natureza da habilidade em combates globais ou vinculados à cena. A janela identifica a magia, apresenta a disputa e mostra o custo da reação.
- **Descanso Intensivo** é a nomenclatura do descanso completo. O Fluxo Extra da ficha pode ser configurado para recuperar nesse descanso.

## Instalação

1. No Setup do Foundry, abra **Game Systems → Install System**.
2. Cole a URL abaixo em **Manifest URL** e clique em **Install**.
3. Crie um mundo e selecione **Multiverso RPG** como sistema.

```text
https://github.com/H0p1nh0/multiverso-rpg/releases/latest/download/system.json
```

[Guia de instalação do Foundry VTT](https://foundryvtt.com/article/tutorial/#installing-a-game-system)

## Atualização e compatibilidade

A versão 1.1.1 é destinada ao Foundry VTT **14** e foi verificada no **Build 369**. O identificador de instalação é `multiverso-rpg`.

Antes de atualizar, faça backup dos dados do mundo pelo Setup e conserve o pacote da versão anterior. Em **Game Systems**, procure **Multiverso RPG** e verifique a atualização. Para uma instalação manual anterior, use o manifesto acima para receber atualizações pelo canal oficial. Confira uma cópia do mundo antes da primeira sessão.

[Versões anteriores e arquivos de instalação](https://github.com/H0p1nh0/multiverso-rpg/releases)

## Limitações

O sistema segue em desenvolvimento e pode apresentar erros. Interpretação de regras, etapas narrativas e efeitos sem automação configurada dependem da mesa. Algumas habilidades deixam a aplicação de dano a cargo do usuário por meio do card. Trajetórias, obstáculos e áreas exigem tokens em uma cena, enquanto os fluxos manuais atendem ao teatro da mente.

## Desenvolvimento

- `main.mjs` registra o sistema. `module/` contém as fichas, os executores e a lógica de combate.
- `templates/`, `styles/` e `lang/` contêm a interface e a localização.
- `tests/` contém os testes automatizados. `scripts/` contém o empacotamento e a medição de passivas.

Com Git, Node.js 24 e PowerShell 7, rode:

```powershell
node --test --test-concurrency=1 tests/*.mjs
node scripts/benchmark-universal-passives.mjs
pwsh -NoProfile -File scripts/package.ps1
```

Para contribuir, abra uma issue ou um pull request com a versão do sistema e do Foundry, os passos para reproduzir e o resultado esperado. Use exemplos de teste sem dados privados.

[Issues](https://github.com/H0p1nh0/multiverso-rpg/issues) · [Histórico de versões](CHANGELOG.md) · [Processo de publicação](PUBLICACAO.md)

## Créditos

Criado e desenvolvido por **H0p1nh0 (Hope)**. Foundry Virtual Tabletop é a plataforma que executa o sistema.
