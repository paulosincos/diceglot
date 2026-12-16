# Dados de teste das notações

- **Não altere um resultado esperado para fazer um teste passar.** Os dois arquivos de paridade registram o que o Roll20 e o Dice Roller fazem de verdade.
- `notation-cases.json` é a versão executável de [docs/syntax.md](../../docs/syntax.md). Se um caso e o texto divergirem, pergunte antes de escolher um lado.

## Casos da especificação

`notation-cases.json` tem `names` (fórmulas salvas e campos usados no grupo `nomes`) e `cases`:

| Campo | Significado |
| --- | --- |
| `group` | o assunto do caso |
| `formula` | a fórmula |
| `dice` | os dados sorteados, em ordem: `[faces, valor, valor, ...]`. `"F"` é o dado Fate. Cada valor é a face natural. |
| `value` ou `list` | o total, ou os valores da lista |
| `breakdown` | o detalhamento |
| `highlight` | o destaque do resultado |
| `itemHighlights` | o destaque de cada item. Sem o campo, todos têm o mesmo `highlight`. |
| `labels` | os rótulos dos itens. Sem o campo, nenhum tem rótulo. |
| `notes` | chaves das notas. Sem o campo, nenhuma. |
| `average` | rolar com `average: true` |
| `names` | usar `names` no `resolve` |
| `ones` | todo sorteio devolve 0, ou seja, a menor face |
| `error`, `vars` | a chave da mensagem e os seus valores. Um `vars.message` que começa com `error.` também é uma chave. |

O teste monta o `random` a partir de `dice` e falha se faltar ou **sobrar** sorteio. Para a face `v` de um dado de `n` faces, o número é `(v - 0.5) / n`; no Fate, `(v + 1.5) / 3`.

## Paridade com o Roll20

[parity-roll20.json](parity-roll20.json) tem quatro listas. `dice`, `value` e `highlight` são como em `notation-cases.json`.

| Lista | Conteúdo | O teste confere |
| --- | --- | --- |
| `documented` | os exemplos da referência, com dados escolhidos por nós. `section` é a seção da página. | o total, o uso de todos os dados e o `highlight`, quando há |
| `recorded` | rolagens reais do Roll20: os dados que saíram e o total que ele mostrou | o mesmo |
| `extensions` | escritas só nossas. `roll20` diz o que ele faz: `invalid` (recusa) ou `cut` (rola só o começo). | que rolam sem erro, com `ataque` = `1d20+5`, `dex` = 3 e uma `table` em que toda célula é `5` |
| `refused` | escritas que o Roll20 aceita sem documentar, e aqui são erro | a chave em `error` |

Um caso sem `highlight` não confere o destaque, porque o Roll20 não mostra quais elementos de um grupo saíram.

As fórmulas de `recorded` foram, em boa parte, geradas ao acaso. Se uma falhar, reduza-a até o menor trecho que ainda falha antes de mexer no código.

## Paridade com a notação Dice Roller

[parity-diceroller-source.json](parity-diceroller-source.json) é a referência verdadeira: o que o Dice Roller 11.4.2 (commit `58b3857`) faz, conferido na documentação e no código dele. A regra de paridade está em [dice-parity.md](../../../../docs/plans/dice-parity.md): vale a documentação dele; onde ela se cala, o código; um defeito claro não é copiado.

| Lista | Conteúdo | O teste confere |
| --- | --- | --- |
| `documented` | os exemplos da documentação, com dados escolhidos por nós | o total e o detalhamento, e as notas, quando há |
| `observed` | o que o código dele dá onde a documentação se cala. `task` é a tarefa do plano que ainda vai implementar o caso; enquanto houver `task`, o teste é `todo` | o mesmo |
| `differences` | onde ficamos com a documentação e não com o código. `diceRoller` é só informativo, e `reason` diz o porquê | o mesmo, com o nosso resultado |

Em `dice`, `[[3,5], 4]` é um dado com faces de 3 a 5 que mostra 4, e `names` alimenta o `resolve`. A tarefa que implementa um `observed` tira o `task` da linha. Cinco linhas já passam hoje e estão numa lista do teste, como proteção contra regressão.

Os dois arquivos abaixo **não são paridade com o Dice Roller**. Eles provam que nada mudou desde a herança do Dice Rolls, e só as fórmulas que uma tarefa do plano muda são regravadas.

[parity-diceroller.json](parity-diceroller.json) foi gerado pelo motor do Dice Rolls 0.3.0, no commit `9f1cc26`.

| Campo | Significado |
| --- | --- |
| `names` | o que `resolve` devolve |
| `cases[].runs` | uma rolagem por semente: `value`, `breakdown`, `highlight` e `notes`, quando há |
| `cases[].average` | o resultado com `average: true`, quando há, com a semente 1 |
| `cases[].roll20` | na notação Roll20: `same` (mesmo total), `changed` (pode mudar) ou `invalid` (erro) |
| `errors` | fórmulas que a notação Dice Roller recusa, com a mensagem em inglês. A semente é 1. |

O sorteio de cada semente é a função `seeded` de [parity-diceroller.test.ts](../parity-diceroller.test.ts), que lê este arquivo e o próximo.

[parity-diceroller-more.json](parity-diceroller-more.json) tem o mesmo formato, sem o campo `roll20`, e foi gerado com a notação Dice Roller no commit `9839e54`, com as sementes 1, 2 e 3 e, para a média, a semente 1. Cobre cada modificador, os pares de modificadores, cada condição, cada tipo de dado, quantidades calculadas, nomes, resultados infinitos e os limites. Um `value` que é `"Infinity"` ou `"NaN"` está escrito como texto, porque o JSON não tem esses números.
