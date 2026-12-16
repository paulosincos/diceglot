# Dados de teste dos motores

Os casos que os testes leem, e o formato de cada arquivo.

- **Não altere um resultado esperado para fazer um teste passar.** Os dois arquivos de paridade registram o que o Roll20 e o Dice Roller fazem de verdade.
- `engine-cases.json` é a versão executável de [docs/syntax.md](../../docs/syntax.md). Se um caso e o texto divergirem, pergunte antes de escolher um lado.

## Casos da especificação

`engine-cases.json` tem `names` (fórmulas salvas e campos usados no grupo `nomes`) e `cases`:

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

[engine-parity-roll20.json](engine-parity-roll20.json) tem quatro listas. `dice`, `value` e `highlight` são como em `engine-cases.json`.

| Lista | Conteúdo | O teste confere |
| --- | --- | --- |
| `documented` | os exemplos da referência, com dados escolhidos por nós. `section` é a seção da página. | o total, o uso de todos os dados e o `highlight`, quando há |
| `recorded` | rolagens reais do Roll20: os dados que saíram e o total que ele mostrou | o mesmo |
| `extensions` | escritas só nossas. `roll20` diz o que ele faz: `invalid` (recusa) ou `cut` (rola só o começo). | que rolam sem erro, com `ataque` = `1d20+5`, `dex` = 3 e uma `table` em que toda célula é `5` |
| `refused` | escritas que o Roll20 aceita sem documentar, e aqui são erro | a chave em `error` |

Detalhes do teste:

- Rode `documented` e `recorded` com o registro padrão de funções e com um `resolve` que devolve `99` para `d`, `kh1`, `floor` e `Roll`. Assim, uma extensão que capture algo do Roll20 aparece como falha.
- Sem `highlight`, não confira o destaque: o Roll20 não mostra quais elementos de um grupo saíram.
- Compare o total com tolerância de `1e-9`.
- As fórmulas de `recorded` foram, em boa parte, geradas ao acaso. Se uma falhar, reduza-a até o menor trecho que ainda falha antes de mexer no código.

## Paridade com o motor Dice Roller

[engine-parity-diceroller.json](engine-parity-diceroller.json) foi gerado pelo motor do Dice Rolls 0.3.0, no commit `9f1cc26`, antes de ele mudar de pasta.

| Campo | Significado |
| --- | --- |
| `names` | o que `resolve` devolve |
| `cases[].runs` | uma rolagem por semente: `value`, `breakdown`, `highlight` (`allMax` é `max`, `allMin` é `min`) e `notes`, quando há |
| `cases[].average` | o resultado com `average: true`, quando há, com a semente 1 |
| `cases[].roll20` | no motor Roll20: `same` (mesmo total), `changed` (pode mudar) ou `invalid` (erro) |
| `errors` | fórmulas que o motor Dice Roller recusa, com a mensagem em inglês. Use a semente 1. |

O sorteio de cada semente:

```ts
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
```

[engine-parity-diceroller-more.json](engine-parity-diceroller-more.json) tem o mesmo formato, sem o campo `roll20`, e foi gerado pelo motor Dice Roller no commit `9839e54`, com as sementes 1, 2 e 3 e, para a média, a semente 1. Cada caso fica numa linha. Cobre cada modificador, os pares de modificadores, cada condição, cada tipo de dado, quantidades calculadas, nomes, resultados infinitos e os limites. Um `value` que é `"Infinity"` ou `"NaN"` está escrito como texto, porque o JSON não tem esses números. O mesmo teste, `parity-diceroller.test.ts`, lê os dois arquivos.
