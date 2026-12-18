# Pendências

Problemas encontrados na revisão geral do repositório, na versão 0.1.1. Cada item diz onde está, como reproduzir e o que se propõe. Quando um item for resolvido, apague-o daqui e registre a mudança no [CHANGELOG](CHANGELOG.md).

Os exemplos usam o pacote construído (`npm run build`) e podem ser rodados com `node --input-type=module -e "..."`.

## 1. Fórmula longa ou aninhada demais lança `RangeError` (bug)

**Onde:** [src/diceroller/parser.ts](src/diceroller/parser.ts) e `failure()` em [src/index.ts](src/index.ts).

`check()` e `roll()` prometem devolver uma falha (`{ error }`) e nunca lançar exceção por causa da fórmula. O parser da notação Roll20 tem limites (`MAX_LENGTH = 1000` caracteres e `MAX_DEPTH = 100` níveis, em [src/roll20/parser.ts](src/roll20/parser.ts)), mas o da notação Dice Roller não tem nenhum. Com uma fórmula grande, a recursão do parser (ou do avaliador) estoura a pilha.

A notação Roll20 também é afetada: ela recusa a fórmula com `tooLong`, mas em seguida `failure()` lê a mesma fórmula com o parser Dice Roller para saber se pode sugerir a outra notação, e é aí que a pilha estoura.

```js
import { check, roll } from './dist/index.js';

roll('('.repeat(3000) + '1' + ')'.repeat(3000), { notation: 'diceroller' });
roll('1+'.repeat(4000) + '1', { notation: 'diceroller' });
roll('1+'.repeat(20000) + '1', { notation: 'roll20' });
check('('.repeat(3000) + '1' + ')'.repeat(3000), { notation: 'roll20' });
// Todas: RangeError: Maximum call stack size exceeded
```

**Proposta:** aplicar no parser Dice Roller os mesmos limites do Roll20: tamanho máximo antes de ler e contagem de profundidade nos parênteses e nos sinais (`tooLong` e `tooDeep`, mensagens que já existem). Acrescentar testes com essas fórmulas nas três notações, para `check` e `roll`.

## 2. Fórmulas salvas podem custar tempo exponencial na notação Dice Roller

**Onde:** `rollName()` em [src/evaluator/index.ts](src/evaluator/index.ts) e `DICEROLLER_RULES` em [src/diceroller/parser.ts](src/diceroller/parser.ts).

Na notação Dice Roller, `countsNames` é `false`: uma fórmula salva usada por nome não conta para o limite de 10.000 dados. O único limite é a profundidade (`MAX_NAME_DEPTH = 10`), que não impede que cada nível use vários nomes. Com `k` usos por nível e `n` níveis, a avaliação faz `k^n` expansões e o detalhamento cresce na mesma proporção.

```js
import { roll } from './dist/index.js';

// n0 = n1+n1+n1+n1+n1+n1, n1 = n2+..., até n8 = 1
const resolve = (name) => {
  const k = Number(/^n(\d+)$/.exec(name)?.[1]);
  if (Number.isNaN(k)) return undefined;
  return k >= 8 ? 1 : { formula: Array(6).fill(`n${k + 1}`).join('+'), notation: 'diceroller' };
};
roll('n0', { notation: 'diceroller', resolve });
// Cerca de 4 s e um detalhamento com milhões de caracteres. Cada nível a mais multiplica por 6.
// Na notação Roll20, a mesma cadeia para em tooManyDice.
```

**Proposta:** um contador de expansões de nomes por rolagem, separado do limite de dados e válido em todas as notações, para que `countsNames` continue mudando só a contagem de dados (e a paridade com o Dice Roller). Ou um limite de tamanho do detalhamento. Escolher o limite e a mensagem de erro, e cobrir com teste.

## 3. `random` fora de [0, 1) lê uma face que não existe

**Onde:** `draw` em `contextOf()`, [src/evaluator/dice.ts](src/evaluator/dice.ts).

O contrato diz que `random` devolve um número de 0 até 1, sem incluir o 1. Se uma função do programa devolver exatamente `1`, um dado com lista de faces (`d[1,2,3]`) lê `faces.values[faces.values.length]`, que é `undefined`. Um dado comum passa a mostrar uma face acima da maior.

**Proposta:** limitar o índice sorteado (`Math.min(..., length - 1)`), ou recusar um `random` fora do intervalo com um erro claro. Baixa prioridade: só acontece com um `random` que quebra o contrato.

## 4. Exportações públicas sem documentação

**Onde:** [src/index.ts](src/index.ts) e [README.md](README.md).

Estas exportações não aparecem no README:

- `rollFormula` e `readFormula`
- `formatNumber`
- `isName`
- `textMessage`
- `DiceError`
- `reviewFormula`, citada só no [docs/syntax.md](docs/syntax.md)

`readFormula` também devolve o tipo interno da árvore (`Formula`, de `src/ast.ts`). Isso põe a árvore na API pública: qualquer mudança nela passa a ser uma mudança incompatível pelo semver.

**Proposta:** decidir, para cada uma, se é API pública. As públicas vão para o README. As que não são deixam de ser exportadas, de preferência antes da 1.0, enquanto ainda é barato.

## 5. Ativar `strict` no TypeScript

**Onde:** [tsconfig.json](tsconfig.json).

Só `strictNullChecks` está ativo. `npx tsc --noEmit --strict` passa hoje com zero erros, então `"strict": true` pode entrar sem mudar o código e passa a proteger o que vier depois (`noImplicitAny`, `strictFunctionTypes` e outros).

## 6. Dependências de desenvolvimento antigas

**Onde:** [package.json](package.json).

- `esbuild` está fixado em 0.17.3, de 2023. O `npm audit` aponta um alerta moderado (o servidor de desenvolvimento aceita requisições de qualquer site). O projeto não usa esse servidor, então não há risco real, mas o alerta fica aparecendo.
- `typescript` está fixado em 5.6.3.
- ESLint 10 e `@eslint/js` 10 já saíram.

**Proposta:** atualizar o `esbuild` primeiro e conferir se o `dist/index.js` continua equivalente (o alvo é ES2018). Depois avaliar o TypeScript e o ESLint.

## 7. A CI roda duas vezes em cada PR

**Onde:** [.github/workflows/ci.yml](.github/workflows/ci.yml).

O workflow roda em `push` de qualquer branch (`'**'`) e também em `pull_request`, então um commit numa branch com PR aberto roda a CI duas vezes.

**Proposta:** limitar `push` à branch principal e deixar `pull_request` cobrir as demais.

## 8. A versão mínima do Node só está num comentário

**Onde:** [package.json](package.json) e [.github/workflows/ci.yml](.github/workflows/ci.yml).

Os testes rodam `node --test` direto sobre arquivos `.ts`, o que exige o Node 22.18 ou mais novo. Isso só está num comentário do workflow. Com um Node mais antigo, `npm test` falha sem dizer o motivo.

**Proposta:** um `.nvmrc` (ou `devEngines` no `package.json`) com `22.18`. Não usar `engines`: ele vale para quem instala o pacote, e o pacote publicado roda em qualquer ambiente ES2018.
