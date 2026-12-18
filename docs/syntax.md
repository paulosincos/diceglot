# Sintaxe das notações

Especificação da notação Roll20, baseada na [Dice Reference do Roll20](https://help.roll20.net/hc/en-us/articles/360037773133-Dice-Reference), com **100% de [paridade](#paridade-com-o-roll20)**. O que é nosso está marcado como **extensão**. Onde a referência é omissa, o comportamento foi observado na caixa de testes da própria página, em 15/12/2026.

Os [dados narrativos](#dados-narrativos), como `2g1y`, e a [notação Dice Roller](#a-notação-dice-roller) são notações à parte. A API do pacote está no [README](../README.md).

A versão executável deste documento são os casos de [notation-cases.json](../tests/fixtures/notation-cases.json) e de [parity-roll20.json](../tests/fixtures/parity-roll20.json). Se um caso e o texto divergirem, pare e pergunte; não escolha um lado.

## Gramática

```
fórmula     := expr [separador texto] FIM
expr        := termo (('+' | '-') termo)*
termo       := unário (('*' | '/' | '%') unário)*
unário      := ('+' | '-') unário | potência
potência    := rotulado ('**' unário)?                  associa à direita; -2**2 = -4
rotulado    := rótulo* primário rótulo*
rótulo      := '[' [texto] ']'
separador   := espaços | [espaços] '\' | (',' | ';' | ':' | '.') espaços
primário    := dado | grupo | chamada | nome | número | tabela | rolagem | '(' expr ')'
chamada     := função '(' [arg (',' arg)*] ')'
grupo       := '{' arg (',' arg)* '}' modGrupo*
arg         := expr
dado        := [quantidade] 'd' faces modDado*
quantidade  := inteiro | '(' expr ')' | rolagem
faces       := inteiro | '%' | 'F' | '(' expr ')' | rolagem
nome        := [A-Za-z_][A-Za-z0-9_]*
função      := nome ('.' nome)*
número      := dígitos ['.' dígitos] | '.' dígitos
tabela      := '[[' link ['|' inteiro] ']]'
link        := [nota] ['#' ['^'] seção]                  sem '[', ']' nem '|'; a nota ou a seção é obrigatória
rolagem     := '[[' expr ']]'                            qual `[[...]]` é rolagem e qual é tabela: veja "Rolagem inline"

modDado     := '!' [cp] | '!!' [cp] | '!p' [cp]
             | 'r' [cp] | 'ro' [cp]
             | 'cs' cp | 'cf' cp
             | 's' | 'sa' | 'sd'
             | 'm' [inteiro] [cpOp] | 'mt' [inteiro] [cpOp]
             | modGrupo
modGrupo    := ('k' | 'kh' | 'kl' | 'd' | 'dh' | 'dl') [inteiro]
             | cpOp                                     sucesso
             | 'f' cp                                   falha, só depois de um sucesso
cp          := [op] alvo
cpOp        := op alvo
op          := '=' | '>' | '<' | '>=' | '<='
alvo        := número | '(' expr ')' | rolagem
```

Regras de leitura:

- **Espaços** são livres entre números, operadores, parênteses, vírgulas e rótulos. Um modificador fica **colado** no dado ou no grupo: `2d6kh1`. Dentro de um dado (`2 d6`), de um número ou entre o modificador e o argumento também não há espaço.
- **Maiúsculas e minúsculas** não fazem diferença no `d`, no `F` e nos modificadores (`2D6KH1`, `4df`). Fazem em nomes e funções.
- **`d` no início** é dado quando vem seguido de dígito, `%`, `(`, de `F` sem letra, dígito ou `_` depois, ou de nada que forme uma palavra. Caso contrário é nome: `dex` é nome e `d20` é dado. Um `d` sozinho dá `error.missingFaces`.
- **Nome seguido de `(`** é função. Uma fórmula salva chamada `max` convive com `max(...)`.
- **Modificadores** são lidos pelo mais longo primeiro: `!!` e `!p` antes de `!`, `ro` antes de `r`, `mt` antes de `m`, `kh` antes de `k`, `sa`/`sd` antes de `s`.
- **Nenhum modificador além dos listados.** Num grupo só valem os de `modGrupo`: `{2d6}!` e `{2d6}s` dão erro.
- **`s` seguido de `d` é sempre `sd`:** em `4d6sdl1` sobra `l1`, que é erro. Escreva `4d6dl1s`.
- **`>` e `<` são inclusivos**, como no Roll20. `>=` e `<=` são sinônimos (**extensão**).
- **Sem operador, o alvo é "igual a":** `!3`, `r1`, `cs20`. Em `m`/`mt`, o número sem operador é a quantidade de iguais.
- **Depois de um alvo, `d` é sempre descarte:** `5d6!3d1` explode no 3 e descarta o menor, e `5d6>1d6` descarta 6 dados. Um alvo rolado (**extensão**) vai entre parênteses: `5d6>(1d6)`.

### Texto livre

Depois da fórmula pode vir um texto, como no Roll20: `1d20+5 Iniciativa`. Ele não muda o resultado e aparece no detalhamento.

- **Onde começa:** depois de um espaço, de `,`, `;`, `:` ou `.` com espaço, ou de uma barra invertida. A barra encerra a fórmula mesmo antes de um sinal: `1d20+5 \ +5 de bônus`.
- **Um nome depois da fórmula também é texto:** `1d20 dex` vale `1d20`. Para somar, escreva `1d20+dex`.
- **Texto com cara de notação é erro** (`error.textLooksLikeDice`), a não ser depois da barra. O Roll20 ignora o `kh3` de `4d6 kh3` sem avisar e soma os quatro dados; aqui a mensagem diz o que fazer. O texto é recusado quando começa, sem diferenciar maiúsculas, com:
  - `+ - * / % ^ < > = ! { } ] )`, ou `(` seguido de um número;
  - um número que não faz parte de uma palavra: `10` é recusado, e `2nd` não;
  - um dado (`d4`, `2d6`, `d%`, `dF`);
  - um modificador com número (`kh3`, `r<2`), ou `kh`, `kl`, `dh`, `dl`, `ro` e `mt` sozinhos.
- **Numa fórmula salva,** o texto é descartado quando ela é usada por nome.
- **Limites que vêm do plugin Flex Dice Roller,** antes do motor: num código inline, um texto com `|`, `](`, `#palavra` ou `dv(` corta a fórmula ou faz o código ser ignorado. O mesmo vale para rótulos. O `|` e o `#` dentro de um `[[...]]` fechado, tabela ou [rolagem inline](#rolagem-inline), não contam.

Como expressão regular, com as flags `iu`:

```
^(?:[-+*\/%^<>=!{}\])]|\(\s*[\d.]|\.\d|\d+(?:[.,]\d+)?(?![\p{L}\w])|\d*d(?:\d|%|f\b|\()|(?:kh|kl|k|dh|dl|ro|r|cs|cf|f|mt|m)[<>=]*\d|(?:kh|kl|dh|dl|ro|mt)\b)
```

## Contas

- **`/`** não arredonda: `7/2` é 3,5. Para arredondar, use `floor`, `ceil` ou `round`.
- **`%`** é o resto, com o sinal do primeiro número: `(0-7)%3` é -1. Aceita decimais.
- **`**`** é potência e vem antes do sinal: `-2**2` é -4.
- **Dividir por zero** é erro, mesmo no meio da conta.

## Dados

| Escrita | Significado |
| --- | --- |
| `NdX`, `dX` | N dados de X faces; sem N, um dado |
| `Nd%` | o mesmo que `Nd100` (**extensão**) |
| `NdF` | dados Fate: -1, 0 ou 1 |
| `(N+Y)dX`, `Nd(X+Y)` | quantidade e faces calculadas, arredondadas como `round` |

- Com quantidade 0 ou negativa, nenhum dado é rolado e a soma é 0. O Roll20 usa `0d0` para transformar um número fixo em rolagem: `{1d6, 5 + 0d0}kh1`.
- Escrita direto, a quantidade precisa ser inteira: `1.5d6` é erro.
- As faces precisam ser 1 ou mais, a não ser que a quantidade seja 0.

### Alvos num dado Fate

O Roll20 usa duas numerações, e nós também:

- **Em `!`, `!!`, `!p`, `r` e `ro`**, o alvo é o **número da face**, de 1 a 3: 1 é o -1, 2 é o 0 e 3 é o +1. Assim, `4dFr1` rerrola os **-1**, `4dFr3` rerrola os +1, e `4dFr0` não rerrola nada. Sem alvo, vale a regra geral: `r` olha a menor face (-1) e `!`, a maior (+1).
- **Em `>`, `<`, `=`, `f`, `cs`, `cf`, `m` e `mt`**, o alvo é o **valor**, de -1 a 1: `4dF>0` conta os 0 e os +1. Um alvo negativo (`4dF>-1`) é erro; o Roll20 corta a fórmula ali.

## Modificadores de dado

A ordem de aplicação é fixa, **não importa a ordem em que foram escritos**:

1. **Explosão e rerrolagem**, um dado por vez, até o fim da cadeia:
   1. sorteia uma face;
   2. se ela explode, o dado fica e um extra é sorteado (volta ao passo 1). **A explosão vence a rerrolagem:** em `3d3!r3`, o 3 explode e não é rerrolado;
   3. se não explode, mas cai num alvo de `r` ou `ro`, ela é trocada por outro sorteio (volta ao passo 1);
   4. senão, o dado fica e a cadeia acaba.
2. **`cs`/`cf`**, pelo valor final do dado.
3. **Manter** (`k`, `kh`, `kl`) e, entre os mantidos, **descartar** (`d`, `dl`, `dh`). `4d6d1kh3` e `4d6kh3d1` são iguais: ficam dois dados.
4. **Sucessos, falhas ou `m`/`mt`**, só nos dados mantidos.
5. **Ordenação**, só na exibição.

| Modificador | Efeito | Padrão sem alvo |
| --- | --- | --- |
| `!` | rola um dado a mais, independente, enquanto o alvo se repetir | maior face |
| `!!` | igual, mas soma tudo no mesmo dado | maior face |
| `!p` | igual a `!`, com -1 em todo sorteio da cadeia depois do primeiro | maior face |
| `r` | rerrola até sair do alvo; pode repetir (`r1r3`) | menor face |
| `ro` | rerrola no máximo uma vez por dado escrito, contando a cadeia inteira dele | menor face |
| `k`/`kh`, `kl` | mantém os N maiores ou menores | N = 1 |
| `d`/`dl`, `dh` | descarta os N menores ou maiores | N = 1 |
| `>N`, `<N`, `=N` | conta sucessos no lugar da soma | — |
| `fN` | cada falha subtrai um sucesso | alvo obrigatório |
| `cs`, `cf` | crítico de exibição; não muda o total; pode repetir | alvo obrigatório |
| `s`/`sa`, `sd` | ordem crescente ou decrescente | — |
| `mN` | marca os valores que aparecem N vezes ou mais; não muda o total | N = 2 |
| `mtN` | o total vira a quantidade de **valores diferentes** que aparecem N vezes ou mais | N = 2 |

- **Com `!!`**, a face que decide a rerrolagem é a última, e o dado inteiro é rolado de novo: em `1d4!!r1`, 4 e depois 1 recomeça do zero.
- **Explosão e rerrolagem** olham a face natural, sem o -1 do `!p`. Os passos seguintes olham o valor final.
- **Explosão, sucesso, ordenação e `m`/`mt`** só podem aparecer uma vez por dado (`error.repeatedModifier`). A explosão conta como uma só entre `!`, `!!` e `!p`.
- **Vários `k` ou vários `d`** no mesmo dado (`4d6dh1dl1`) são **extensão**. Valem na ordem em que foram escritos, e os de manter sempre antes dos de descartar.
- **Condição em `m` e `mt`:** vale para o valor repetido. Em `5d6mt3>4`, conta um valor que apareça 3 vezes e seja 4 ou mais.
- **Sem condição, `m` e `mt` ignoram valores negativos,** que só existem no dado Fate. `4dFmt` com -1, -1, +1 e +1 dá 1. Com condição, vale só ela: `4dFmt2<0` conta o -1.
- **Manter mais dados do que há** mantém todos, e **descartar mais do que há** descarta todos. `kh0` descarta todos, e `d0`, nenhum.
- **Alvos decimais** (`3d6>2.5`) são **extensão**.
- **`f` longe do sucesso** (`3d6>2dh1f1`) é **extensão**. Sem um sucesso antes, `f` é erro.
- **A ordenação** inclui os dados descartados.
- **Sucesso com `mt`:** o total é o de `mt`.
- **Um dado que é sucesso e falha** conta nos dois: o efeito é zero.
- **Com `!`, cada dado extra é independente** para manter, descartar e contar. Com `!!`, há um dado só.
- **Empate ao manter ou descartar:** é escolhido o primeiro da esquerda, seja para ficar ou para sair. Em `2d6kh1` com dois 4, fica o primeiro; em `2d6dl1`, sai o primeiro. Só muda a marca, nunca o total.
- **Alvo rolado** é rolado uma vez por dado escrito, e não para cada face. Os alvos de explosão, rerrolagem, `cs` e `cf` são rolados antes dos dados; os de sucesso, falha e `m`/`mt`, depois.

## Grupos

Um grupo junta rolagens para manter, descartar ou contar. Sem modificador, ele soma.

| Conteúdo | Sobre o que os modificadores atuam |
| --- | --- |
| várias expressões, `{4d6+2d8, 3d20+3}` | o total de cada expressão |
| uma expressão que produz uma lista | cada resultado da lista |
| uma expressão com dados ou grupos, `{4d6+3d8}k4` | cada dado, e cada grupo interno como uma peça só |
| uma expressão sem dados próprios, `{max(1d8, 1d6)+2}` | o total dela, só para contar. Manter e descartar não têm efeito: `{5}d1` é 5. |

Na expressão única com dados:

- **Manter e descartar** comparam os dados de todos os termos, pela face, sem a conta em volta. Depois a conta é refeita só com os que ficaram: `{2d6+3}kh1`, `{3d6*2}kh1`, `{2d4+1d4*2}k1`.
- **Contar** faz a conta **para cada dado**, como se ele fosse o único do termo, e compara o resultado com o alvo. `{3d20+5}>21` conta os dados com 16 ou mais, e `{10-3d6}>5`, os com 5 ou menos. Vale qualquer conta, inclusive `floor`, `ceil`, `round` e `abs`: `{floor(3d6/2)}>2`.
- **Contar exige um só termo com dados ou grupos.** `{3d6+2d4}>4` dá `error.groupShape`, e o Roll20 também recusa. Separe por vírgula ou conte em cada dado.
- **Manter antes, contar depois:** `{3d6+1}k2>4` conta só entre os dois mantidos.
- **Uma contagem dentro do grupo** é refeita ao manter (`{3d6>3}kh1`) e trocada pela de fora ao contar (`{3d6>3}>1` conta os dados com 1 ou mais).

**Grupo dentro de grupo.** Num grupo de uma expressão, um grupo interno é **uma peça só**, que vale o total dele:

| Fórmula | Dados | Resultado |
| --- | --- | --- |
| `{{1d6+1d8}}kh1` | 3 e 5 | 8: há uma peça, e ela fica |
| `{{2d6}k1+2d4}kh2` | 2, 5 e 3, 1 | 8: as peças valem 5, 3 e 1 |
| `{{2d6}k1+2d4}d1` | 2, 3 e 4, 4 | 8: as peças valem 3, 4 e 4, e sai o grupo interno |
| `{{1d6,1d6}+3}d1` | 3, 6 | 3: sai o grupo inteiro, e fica o +3 |

- Uma peça que sai vale 0 na conta, e todos os dados dela ficam descartados.
- **Parênteses e `floor`, `ceil`, `round`, `abs` não criam peça:** em `{(2d6)+2d4}kh2` são quatro dados soltos.
- **Contar sobre um grupo interno** (`{{3d6}k2+1}>4`) é **extensão**, e compara o total dele. O resultado é 1 ou 0.
- Num grupo com **vírgula** nada muda: cada expressão vale o seu total.

**Extensões:** misturar número e dado (`{1d6, 5}kh1`) ou contagem e soma (`{3d6>3, 2d8}`), que o Roll20 recusa.

## Nomes e rótulos

- **Nome** (**extensão**): fórmula salva ou campo numérico da nota. Vale o que a fórmula devolver, inclusive uma lista.
- **Nome desconhecido** só dá erro ao rolar. `check` não confere nomes, porque os campos dependem da nota.
- **Rótulo** `[texto]`: comentário que aparece no detalhamento, antes ou depois do valor. Pode ser vazio, e não pode conter `]`. Um `[[...]]` fechado com `]]` não é rótulo: é uma [tabela](#tabelas) ou uma [rolagem inline](#rolagem-inline).
- **Rótulo no fim de um argumento** de função ou de grupo dá nome aos resultados desse argumento: `each({1d20+5[Ataque], 2d6+3[Dano]})` mostra `Ataque: 25, Dano: 10`.
  - O nome acompanha o resultado nas contas seguintes: `each({1d20[Ataque], 2d6[Dano]})+2` continua com os dois nomes.
  - Numa conta entre dois resultados com nome, fica o da esquerda.
  - Quando o argumento é aberto em dados, o nome não se repete em cada um: `each(2d6[Fogo])` mostra `2, 5`.
  - `max` e `min` devolvem o resultado escolhido com o nome dele. Um grupo que soma ou conta perde os nomes.
  - Um rótulo fora de argumento, inclusive no fim da fórmula, só aparece no detalhamento.

## Listas de resultados

**Extensão.** Uma expressão pode produzir vários resultados. A lista segue aberta pelo resto da fórmula, e cada operação vale para cada resultado. No fim, a rolagem tem N resultados, a menos que um agregador os reduza.

```
wild(3d4!, 1d6!)          →  3, 2, 5
wild(3d4!, 1d6!)+2        →  5, 4, 7       o +2 vale para cada um
{wild(3d4!, 1d6!)+2}kh1   →  7             o grupo reduz a um
{wild(3d4!, 1d6!)+2}>4    →  3             quantos passaram de 4 ou mais
```

1. **Lista com número:** a conta vale para cada resultado, nos dois sentidos.
2. **Cada dado escrito é rolado uma vez.** Em `repeat(3, 1d6)+1d4`, o mesmo `1d4` é somado aos três. Para rolar um por resultado, escreva `repeat(3, 1d6+1d4)`.
3. **Lista com lista:** do mesmo tamanho, combina par a par; de tamanhos diferentes, `error.listSizes`.
4. **`floor`, `ceil`, `round`, `abs` e o sinal `-`** valem para cada resultado.
5. **Agregadores:** qualquer grupo `{...}`, `max` e `min`. Um grupo com vários elementos abre as listas que recebe e trata cada resultado como um elemento.
6. **Não há lista dentro de lista.** `repeat(2, each(2d6))` dá quatro resultados.
7. **Uma lista de um só resultado é um número.** Assim, a mesma fórmula serve para um ataque ou vários.
8. **Onde só cabe um número** (quantidade, faces, alvo), uma lista dá `error.listHere`.
9. **Limite:** 100 resultados.

## Tabelas

**Extensão.** `[[Nota#Seção]]` sorteia uma linha de uma tabela de uma nota, e vale a célula sorteada.

| Fórmula | Resultado |
| --- | --- |
| `1d6+[[Armas#Dano]]` | soma o valor sorteado |
| `[[Armas#Dano\|2]]*2` | usa a segunda coluna |
| `repeat(3, [[Tesouros]])` | três linhas sorteadas, cada uma um resultado |
| `[[#Encontros]]+1` | a tabela está na nota da rolagem |

### Como se lê

- **Só é tabela um `[[...]]` fechado com `]]`,** com texto sem colchetes e que [não é uma rolagem inline](#rolagem-inline), no lugar de um valor. Antes de ler um rótulo, o parser confere se ali há uma tabela ou uma rolagem, antes e depois de um valor. Um rótulo pode vir antes ou depois dela: `[[A]][Nome]` e `[Nome][[A]]`.
- **`[[fogo] 1d6` e `1d6 [[fogo]` continuam sendo rótulos,** como no Roll20, porque falta o segundo `]`.
- **Depois de um valor** (`1d6 [[Armas]]`, `1d6[[Armas]]`, `1d6 [[2d6]]`), é `error.unexpected` na posição do `[`: falta o operador. O Roll20 ignora a tabela em silêncio.
- **A coluna** vem depois do `|`, dentro do link, e é um inteiro de 1 em diante. Outra coisa (`0`, `x`, vazia, `1.5`, `2|3`) ou um link sem nota nem seção (`[[#]]`, `[[|2]]`) dá `error.tableShape`, com o texto de dentro dos colchetes. Os espaços ao redor do link e da coluna não contam.
- **Só a notação Roll20 tem tabelas.**

### O que vale a célula

1. **Um número** (`5`, `-2`, `1.5`): o número. Um número com mais de 9 dígitos inteiros, ou com unidade (`5 gp`), é texto.
2. **Um código inline inteiro** (`` `dice: 2d6` ``, com ou sem marcador): a fórmula dele, lida na notação do marcador. É o único caso em que a célula é narrativa: solta, `2g1y` é texto.
3. **Uma fórmula do Roll20:** a célula inteira é lida sem sobrar texto, tem pelo menos um dado, uma tabela ou uma função, e todos os nomes dela são conhecidos. `2d6+3` é fórmula. `Espada`, `ataque`, `2d6 goblins` e `2d6+forca` (com `forca` desconhecido) não são.
4. **Qualquer outra coisa é texto.** Vale sozinha, em `repeat` e numa fórmula salva usada sozinha. Numa conta, num grupo, em `max` ou em `min`, dá `error.notNumber`.

- **Uma fórmula na célula** se comporta como uma fórmula salva: os dados dela entram na fórmula, ela conta no limite de nomes dentro de nomes e aparece entre parênteses se for uma conta. O destaque é o dos dados dela.
- **Um erro dentro dela** vem como `error.tableCell`, com o nome da tabela e o erro. Quando a célula leva a outra, vale a tabela em que o erro aconteceu.
- **Uma célula que cita um nome desconhecido é texto,** e uma fórmula só de nome (`ataque`) também. Para usar uma fórmula salva na célula, escreva `` `dice: ataque` ``.
- **Os nomes e os links da célula** partem da nota da rolagem, e não da nota da tabela: `[[#Seção]]` numa célula procura na nota da rolagem.
- **Detalhamento:** o `[[...]]` é trocado pelo número, pelo detalhamento da fórmula ou pelo texto.
- **O sorteio da linha** usa um `random`, e conta como um dado do limite de 10.000.
- **`|avg`** dá `error.averageTable`.

## Rolagem inline

`[[2d6]]` rola a fórmula que está dentro e vale o total, como um número já pronto. É a rolagem embutida da referência do Roll20, que mostra `[[2d6]]d5`.

| Fórmula | Dados | Resultado |
| --- | --- | --- |
| `[[3d6]]` | 3, 4, 5 | 12, detalhamento `([3, 4, 5])` |
| `[[5+3]]` | | 8, detalhamento `(5+3)` |
| `[[2d6]]+3` | 3, 4 | 10, detalhamento `([3, 4])+3` |
| `[[2d6]]d5` | 3 e 4 no 2d6, depois sete d5 | a quantidade é 7 |
| `1d[[2d4]]` | 2 e 3 nos d4 | um dado de 5 faces |
| `3d6>[[1+3]]` | 3, 4, 5 | 2: o alvo é 4 |
| `[[ 3d6>[[1+3]] ]]` | 3, 4, 5 | 2, uma dentro da outra |
| `{[[1d6]], 5}kh1` | 3 | 5: o grupo compara dois números |

### Quando é rolagem e quando é tabela

Um `[[...]]` fechado é **rolagem** quando o texto de dentro:

1. tem outro `[[` dentro; ou
2. não tem `|` nem `#`, é lido **inteiro** como fórmula do Roll20, sem sobrar texto, e tem um dado ou uma função, ou é uma conta só de números com `+`, `*`, `%` ou `**` e ao menos um operador.

Todo o resto continua [tabela](#tabelas): `[[Armas]]`, `[[2026-12-16]]`, `[[5]]`, `[[dex]]`, `[[Armas + Escudos]]`, e também `[[-5]]`, `[[1-3]]`, `[[10/12]]`, `[[{1,2}kh1]]` e `[[1d6 fogo]]`, em que o texto de dentro não é uma rolagem. Um `|` ou um `#` dentro faz a tabela: `[[1d6|1]]` é a coluna 1 da nota `1d6`, e é assim que se lê uma nota com esse nome.

- **Muda de sentido** uma nota cujo nome já é uma fórmula com dado, ou uma conta de `+ * % **`: `[[d20]]`, `[[1d6]]`, `[[2d6+3]]`, `[[5+3]]`, `[[2*3]]`, `[[3%2]]`, `[[max(1,2)]]`. Antes eram a tabela da nota com esse nome.
- **A regra é uma só.** O pacote exporta `isInlineRoll(texto)`, que decide por um texto, e `findLinks(texto)`, que acha os `[[...]]` fechados e diz se cada um é rolagem ou tabela. O plugin Flex Dice Roller usa as duas. Quem passa `functions` ou `modifiers` no pedido decide com os dele.
- **Colchetes** são contados até se fecharem: `[[1d6[fire]]]` e `[[ 3d6>[[1+3]] ]]` fecham no fim. `[[fogo] 1d6` e `1d6 [[fogo]` continuam rótulos, porque não fecham.
- **No plugin Flex Dice Roller,** `dice: [[2d6]]` rola, e `dice: [[2d6]]|avg` rola com a flag `avg`. Uma coluna depois do link é tabela: `dice: [[2d6]]|2` é a coluna 2 da nota `2d6`. Um `|` dentro de qualquer `[[...]]` fechado não separa flags.

### O que vale

- **O total.** Os dados de dentro são sorteados na ordem em que aparecem (`[[1d4]]+[[1d6]]` sorteia o d4 primeiro), e **não são peças** do que está em volta: em `{[[1d6]], 5}kh1` o grupo compara dois números.
- **Onde cabe:** no lugar de um valor, da quantidade, das faces e de um alvo de sucesso, uma dentro da outra. Um alvo de sucesso é sorteado depois dos dados, como qualquer outro. Uma lista de resultados dentro dela dá `error.listHere`. No `N` de `k` e `d` (`2d6kh[[1d2]]`) e dentro de rótulos, não cabe.
- **Detalhamento:** como valor, a rolagem aparece entre parênteses, com o detalhamento de dentro e os rótulos dele: `([3, 4])`, `([4][fire])`. Como quantidade, faces ou alvo, a de dentro não aparece.
- **Destaque:** os dados de dentro **colorem** o resultado de fora, como no Roll20 (conferido lá): `[[1d20]]+1` com 20 no d20 é colorido. Um dado descartado não conta, nem uma rolagem que o grupo ou a função de fora descartou: `{[[1d20]], 5}kh1` com 1 no d20 não tem destaque. Como quantidade, faces ou alvo, a de dentro não colore.
- **`|avg`:** vale a média de dentro. `[[2d6]]` dá 7, com detalhamento `([3.5, 3.5])`.
- **Só a notação Roll20** lê rolagem inline. Na Dice Roller, `[[1d6]]` dá `error.unexpected`.

## Funções

| Função | Origem | Efeito |
| --- | --- | --- |
| `floor(x)`, `ceil(x)`, `round(x)`, `abs(x)` | Roll20 | para cada resultado. `round(2.5)` é 3 e `round(-2.5)` é -2. |
| `max(x, ...)`, `min(x, ...)` | extensão | o maior ou menor resultado entre todos os argumentos; no empate, o primeiro |
| `each(x)` | extensão | abre `x` em vários resultados |
| `repeat(n, x)` | extensão | rola `x` de novo `n` vezes (1 a 100), um resultado por vez |
| `wild(traço, selvagem)` | extensão | teste de Savage Worlds |

### `each(x)`: abrir em vários resultados

É o inverso do grupo. O que conta como parte de `x`:

| `x` | Partes |
| --- | --- |
| uma lista | os próprios resultados |
| um grupo com vários elementos, sem contagem de sucessos | cada elemento **mantido**: `each({1d20, 1d12, 1d8}kh2)` |
| dados, com ou sem grupo, sem bônus | cada dado mantido. Um dado com `!` ou `!p` e os seus extras são uma parte só, que vale a soma dos mantidos; ela só some se todos foram descartados. |
| um valor sem dados próprios (número, função, contagem) | o próprio valor |
| dados com bônus, em outra conta ou dentro de `floor`, `ceil`, `round` e `abs`: `each(3d6+2)` | erro `error.notParts`: o bônus vai fora, `each(3d6)+2` |

### `wild(traço, selvagem)`: Savage Worlds

`wild(3d8!, 1d6!)+2` é um ataque com Cadência de Tiro 3 e bônus 2, com três resultados. `wild(1d8!, 1d6!)+2` é um teste comum, com um resultado.

- **Partes:** cada argumento é dividido como em `each`. Cada dado de traço é um ataque, e o selvagem precisa ser um dado só (`error.oneWildDie`).
- **Resultado:** com N dados de traço, ficam os N maiores entre os de traço e o selvagem. Sai o menor; no empate, o primeiro. A ordem é a dos dados, com o selvagem no fim.
- **Falha crítica:** mais da metade dos dados de traço com 1 natural **e** o selvagem com 1 natural. Todos os resultados ficam com destaque de falha, e o texto ganha a nota "Falha crítica" (`result.criticalFailure`). Dados extras de explosão não contam.
- **A nota aparece uma vez só,** mesmo com vários testes na fórmula (`repeat(3, wild(1d8!, 1d6!))`), e continua aparecendo se o resultado for descartado depois.
- **Convicção e bônus vão fora da função:** `wild(1d8!, 1d6!)+1d6!+2`. Assim, o dado de Convicção não conta para a falha crítica.
- **Sem falha crítica,** o teste não tem destaque.

## Destaque

Cada resultado tem o seu: `max` (verde), `min` (vermelho), `mixed` (azul) ou nenhum. A regra é a do Roll20: **basta um dado crítico**. Só contam os dados mantidos que entram naquele resultado.

1. **Sucesso crítico:** o valor final do dado é a maior face ou, se ele tem `cs`, atende a algum `cs`.
2. **Falha crítica:** o valor final é a menor face ou, se ele tem `cf`, atende a algum `cf`.
3. Só sucessos dão `max`; só falhas dão `min`; os dois, no mesmo dado ou em dados diferentes, dão `mixed`.

- **`cs` substitui o crítico padrão,** e `cf`, a falha padrão. Em `1d20cs10`, o 20 não é crítico, mas o 1 continua sendo falha.
- **Um dado Fate** só é crítico com `cs` ou `cf`.
- **Com `!!`**, vale a soma: `1d6!!` com 6 e 5 vale 11 e não é crítico.
- **Contagens** (`>`, `f`, `mt`) também têm destaque, pelos dados.
- **Os dados de uma [rolagem inline](#rolagem-inline)** usada como valor contam para o resultado de fora.
- **Uma função pode definir o destaque** (**extensão**), inclusive "sem destaque", como `wild`. Aí só contam as marcas de funções daquele resultado, e não os dados.

Numa lista, o resultado inteiro só tem destaque quando todos os itens têm o mesmo.

## Média (`|avg`)

Cada dado vale a média das suas faces. Explosão, rerrolagem, `cs`/`cf` e `m` são ignorados; manter, descartar e as funções funcionam. Sucessos e `mt` dão `error.noAverage`, e uma tabela dá `error.averageTable`. Não há destaque nem falha crítica. Onde é preciso um número inteiro (quantidade, faces e o `n` de `repeat`), a média é arredondada como `round`: `repeat(1d4, 1d6)` dá 3 resultados.

## Detalhamento

O texto da fórmula, com cada parte rolada trocada pelo que saiu. Espaços, sinais, rótulos e o texto livre ficam como foram escritos.

| Parte | Como aparece |
| --- | --- |
| dado, com os modificadores | `[5, 2d, 6, 3]` |
| rolagem inline, como valor | entre parênteses, com o detalhamento de dentro: `([3, 4])` |
| modificadores de grupo | somem: `{[3d], [6!, 2]}` |
| campo da nota | o valor |
| fórmula salva | o detalhamento dela; entre parênteses se for uma conta (`+ - * / % **` ou sinal) e não estiver sozinha |
| tabela | a célula sorteada: o número, o detalhamento da fórmula (como uma fórmula salva) ou o texto |
| argumento rolado várias vezes | uma rolagem por vez, separadas por `; ` |
| dados que a função rola por conta própria | `[...]` depois do `)` |

Marcas depois do valor, na ordem em que acontecem: `r` rerrolado, `!` explodiu, `d` descartado, `*` sucesso, `-` falha, `m` igual a outro. Um dado que uma função não usou no resultado também recebe `d`. Um dado usado por vários resultados só recebe `d` se nenhum dos mantidos o usar. Quando um grupo conta, as marcas `*` e `-` de dentro dele dão lugar às da contagem de fora. Uma face trocada por rerrolagem não aparece.

Num grupo que compara **totais**, a marca `*` ou `-` só aparece quando o elemento tem um único dado mantido.

## Limites

| Limite | Valor | Erro |
| --- | --- | --- |
| dados por fórmula, com explosões, rerrolagens e fórmulas salvas. Cada argumento rolado, cada fórmula salva usada e cada tabela sorteada também contam 1. | 10.000 | `error.tooManyDice` |
| resultados numa lista | 100 | `error.tooManyResults` |
| tamanho da fórmula | 1.000 caracteres | `error.tooLong` |
| expressões dentro de expressões | 100 | `error.tooDeep` |
| nomes dentro de nomes, e células de tabela que são fórmulas | 10 | `error.selfRef` |
| número escrito | 1.000.000.000 | `error.tooLarge` |

Um resultado que não é um número finito dá `error.notFinite`.

## Dados narrativos

Os dados de Genesys e Star Wars, escritos como o plugin Dice Roller os escreve: `2g1y1p`, `3pro boo`. São uma terceira notação, de nome `narrative`.

```
narrativo := dado (' '? dado)*
dado      := dígitos? (palavra | letra)
```

| Dado | Faces | Letras (maiúsculas ou minúsculas) | Palavras |
| --- | --- | --- | --- |
| Habilidade (ability) | 8 | `g`, `a` | |
| Proficiência (proficiency) | 12 | `y`, `p` (ver abaixo) | `pro` |
| Dificuldade (difficulty) | 8 | `p`, `d` | `diff` |
| Desafio (challenge) | 12 | `r`, `c` | |
| Vantagem (boost) | 6 | `b` | `boo` |
| Complicação (setback) | 6 | `s`, `k` | `sb`, `blk` |
| Força (force) | 12 | `w`, `f` | |

- **Sem número, vale um dado:** `ggp` são dois de habilidade e um de dificuldade. Com número, são tantos dados quanto ele diz: `2g1y`. O zero é válido e não rola nada (`0g`).
- **As palavras só valem em minúsculas, e a mais longa vence:** `sb` é um dado só, e não um `s` e um `b`. Onde `sb` não pode ser a palavra, como em `sblk` e `sboo`, é um `s` seguido da palavra. `Sb`, com `S` maiúsculo, são dois dados.
- **`p` é proficiência** quando a fórmula tem `a`, `c` ou `d` em qualquer lugar (inclusive o `d` de `diff`), e **dificuldade** nos outros casos. Em `2g1y1p`, o `p` é dificuldade. Em `1a2p`, é proficiência. Em `1diff1p`, `diff` é dificuldade e `p` é proficiência.
- **Um espaço, no máximo, entre dois dados**, e nenhum antes do primeiro nem depois do último.
- **Letras e palavras não se misturam com contas:** `2g1y+1` não é narrativa.

### Quando uma fórmula é narrativa

A fórmula **inteira** é feita de dados narrativos, e tem dois dados ou mais, ou um só **com número** (`1w`, `3pro`). `w`, sozinho, não é: o Dice Roller também não aceita um dado só, e o de Força costuma ser rolado sozinho, então o número é exigido.

```
letra   = [GgAaYyPpRrCcBbKkWwFfSs]        sem o d
palavra = pro|diff|boo|blk|sb
^(?:\d*(?:palavra|letra)(?: ?\d*(?:palavra|letra|[Dd]))+|\d+(?:palavra|letra))$
```

- **A fórmula não pode começar pela letra `d`**, como no Dice Roller. `1dS`, `4dF` e `3d` são dados comuns, e `d` é um nome.
- **Nenhuma fórmula que o Roll20 ou o Dice Roller leem hoje vira narrativa.** Isso foi conferido com todos os textos de até 4 caracteres do alfabeto acima, mais `d`, `o`, `i`, `l`, dígitos e espaço (`tests/narrative-exhaustive.test.ts`, com `NARRATIVE_FULL=1`). A única diferença é que um nome (`cab`, `gd`) também tem a forma de dados narrativos: quem escolhe é o programa que usa o pacote. No plugin Flex Dice Roller, **o nome vence**: se a fórmula inteira é uma só palavra e é uma fórmula salva ou um campo numérico da nota, ela é um nome.
- **No plugin Flex Dice Roller, um marcador também vence:** `2g1y|roll20` é lida pelo Roll20 e dá erro.

Uma diferença proposital do Dice Roller: lá, um defeito transforma `diff` em proficiência. Aqui, `diff` é dificuldade, como diz a documentação dele.

### Faces

Da face 1 à última. S sucesso, F falha, V vantagem, A ameaça, T triunfo, D desespero, L luz, E escuridão, `–` vazia.

| Dado | Faces |
| --- | --- |
| Vantagem (boost) | –, –, VV, V, SV, S |
| Complicação | –, –, F, F, A, A |
| Habilidade | –, S, S, SS, V, V, SV, VV |
| Dificuldade | –, F, FF, A, A, A, AA, FA |
| Proficiência | –, S, S, SS, SS, V, SV, SV, SV, VV, VV, T |
| Desafio | –, F, F, FF, FF, A, A, FA, FA, AA, AA, D |
| Força | E, E, E, E, E, E, EE, L, L, LL, LL, LL |

### Resultado

- **Sucesso e falha se anulam, e vantagem e ameaça também.** Os outros símbolos não se anulam.
- **O triunfo também vale um sucesso**, e o desespero, uma falha. O triunfo continua na lista: `2 Sucesso, 1 Triunfo`.
- Aparecem só os símbolos que sobraram, nesta ordem: sucesso ou falha, vantagem ou ameaça, triunfo, desespero, luz, escuridão. Sem nenhum, ou com quantidade zero (`0g`), o resultado é **vazio** (`items: []`), e o programa mostra "Nada".
- **Destaque:** triunfo é `max`, desespero é `min`, e os dois, `mixed`. Sucesso comum não destaca. Conta o que saiu nos dados, antes de os símbolos se anularem.
- **Detalhamento:** cada dado escrito é trocado pelas faces que saíram, uma por dado: `[Sucesso, Sucesso + Vantagem][–][2 Ameaça]`. Um dado escrito com quantidade zero mostra `[]`.
- **Limite:** cada dado conta no limite de 10.000, conferido **antes** de sortear o primeiro: `10001g` e `5000g5000y1b` dão `error.tooManyDice` sem sortear nada. Cada dado é um sorteio, da esquerda para a direita.
- **`|avg`** dá `error.averageSymbols`, mesmo em `0g`.
- **Fórmula salva narrativa:** pode ser usada por nome. Sozinha, dá o resultado dela; em `repeat(3, pericia)`, dá três resultados; numa conta, num grupo, em `max` ou em `min`, dá `error.notNumber`.

## A notação Dice Roller

A segunda notação, que o programa escolhe com `notation: 'diceroller'`: a do plugin [Dice Roller](https://github.com/javalent/dice-roller), versão 11.4.2. Não tem grupos, funções, tabelas, rolagem inline nem texto livre. Espaços e `{}` são ignorados.

```
fórmula     := expr
expr        := termo (('+' | '-') termo)*
termo       := unário (('*' | '/') unário)*
unário      := ('+' | '-') unário | potência
potência    := primário ('^' unário)?                    associa à direita
primário    := número | dado | nome | 'F' | '(' expr ')' modDado*
dado        := [quantidade] 'd' [faces] modDado* condição*
quantidade  := inteiro | '(' expr ')'
faces       := inteiro | '%' | 'F' | 'S' | inteiro '%' | '[' lista ']'
modDado     := '!' [vezes] | '!!' [vezes] | 'r' [vezes] | 'k' ['h' | 'l'] [inteiro]
             | 'd' ('h' | 'l') [inteiro] | 's' ['a' | 'd'] | 'u'
vezes       := inteiro | 'i'
condição    := ('=' | '=!' | '<' | '>' | '<=' | '>=' | '=<' | '=>' | '-=' | '=-') alvo
alvo        := número | [inteiro] 'd' [facesSimples]       um alvo rolado
```

### A regra de paridade

1. **O que a documentação dele diz** vale.
2. **Onde ela se cala, vale o que o código 11.4.2 faz.**
3. **Um defeito claro não é copiado:** o que contraria a documentação, zera o total ou ignora em silêncio o que foi escrito. Cada um está na tabela abaixo, com o motivo em [parity-diceroller-source.json](../tests/fixtures/parity-diceroller-source.json).
4. **O que ele recusa ou quebra** pode ser extensão nossa: `-1d6`, `2^-1`, `1.5`, `dF`, `dS`, `(1d4)dF`, `4d6sdl1`, `>d6`.

Os exemplos da documentação e o que o código dá onde ela se cala são os testes de [parity-diceroller-source.test.ts](../tests/parity-diceroller-source.test.ts). Os outros dois arquivos de paridade só provam que nada mudou desde o Dice Rolls 0.3.0, e não são a referência (veja o [README das fixtures](../tests/fixtures/README.md)). Onde o Dice Roller e o Dice Rolls divergem, vale esta regra.

### O que esta notação faz

- **Quantidade e faces omitidas:** `d6` é um dado e `3d` tem 100 faces. O pedido pode trazer `defaults: { count, faces }`, e cada um vale se for um inteiro de 1 em diante; o resto vale o padrão. `%` é sempre 100, `F` sozinho usa `count`, e o `defaults` vale também no alvo (`3d6>1d`) e numa fórmula salva. Só esta notação lê `defaults`: no Roll20, `3d` é erro.
- **`F` sozinho** é `1dF`, quando não vem letra, dígito ou `_` depois. `Foo` e `F1` são nomes. No Roll20, `F` é um nome, e `reviewFormula` marca a fórmula como mudada.
- **Alvo rolado** (`5d6>1d6`) é sorteado de novo para cada dado conferido, da esquerda para a direita, com todas as condições na ordem escrita. Em `!` e `r`, é sorteado a cada conferência. No Roll20, é sorteado uma vez por dado escrito. Com a quantidade escrita, o alvo pode omitir as faces (`3d6>1d`, de 100 faces) ou escolhê-las (`3d6>1d[1,3]`). Um alvo que é número não sorteia nada.
- **Um dado só no termo:** `k`, `kh`, `kl`, `dl` e `dh` não agem. `1d20dl1` dá o valor do dado, e no Roll20 dá 0. Contam os extras de explosão e os dados já descartados: `1d6!dl1` com 6 e 2 tem dois dados e descarta o 2. `reviewFormula` marca `1d6dl1` como mudada.
- **Modificador repetido:** `!`, `!!`, `r`, `u` e `s` existem uma vez por dado. O último substitui o anterior e fica no lugar do primeiro, só com as condições dele: `1d6!3!1` explode uma vez. `!` e `!!` são tipos diferentes. `k`, `kh`, `kl`, `dl` e `dh` valem na ordem escrita.
- **O `i`** (sem limite, até 100 vezes) vale também antes de outro modificador: `4d6rikh3`. `4d6rix` continua erro.
- **Parêntese com um termo de dados** aceita modificadores depois, como o termo: `(4d6)kh3` e `(4d6!)kh3` valem `4d6kh3` e `4d6!kh3`, e `(4d6!)!` é o `!` repetido. `(4d6+1)kh3`, `(2d6)>3` e `(4d6>3)kh2` continuam erro.
- **Dígito 0 em `dX%`:** vale sempre 0 e não sorteia. `1d20%` dá 10 ou 20, e `1d100%` dá 100. Zeros à esquerda não são dados: `1d06%` é um d6, e só zeros (`1d00%`) valem 0.
- **Dado Fate** aceita modificadores com letra: `4dFkh2`, `4dFr`, `4dFs`, `4dFu`, `4dFdl1`. Sem quantidade, `dF` seguido de letra é um nome.
- **Empate ao manter ou descartar:** entre dados iguais, fica sempre o primeiro escrito. `2d20kh1` e `2d20dl1` com 7 e 7 dão `[7, 7d]`.
- **Resultado que não é finito** (`2^1024`, `(-8)^(1/3)`) é `error.notFinite`, como no Roll20.
- **Destaque:** conta só se todos os dados que contam são críticos, e não basta um, como no Roll20.

### Diferenças que ficam

Cada uma tem um teste em `differences`, no arquivo de referência:

| Escrita | Dice Roller 11.4.2 | Aqui |
| --- | --- | --- |
| `5d6>=5-=1` | `-=` nunca casa | vale -1, como documentado |
| `1d[3,5]` | só 3 ou 5 | de 3 a 5, como documentado |
| `1d[3-5]` | 3 ou 4 | de 3 a 5 |
| `2d6!!N` | até N+1 extras | até N, como documentado |
| `4d6kh3>=4`, `4d6s>3`, `4d6u>3` | ignora a condição e soma | conta |
| `4d6kh3dl1`, `3d6dh1kh1` | o último `k`/`kh`/`dl` substitui o anterior, o mesmo entre `kl` e `dh`, e um grupo não vê o que o outro tirou | valem na ordem escrita |
| `2d6kl2`, `2d6dh0` | 0 | mantém todos |
| `2d6dl3` | sobra um dado | descarta todos |
| `2d4!dl1` | descarta dados a mais | descarta 1 |
| `(3-3)d6`, `0d6` | rola 1 dado | não rola nenhum |
| `(1d4)d6` | quebrado: rola `1d6` | quantidade calculada |
| `3d6=>4`, `=<` | nunca casam | `>=` e `<=` |
| `1d[5,1,3]!` | explode na última face escrita | explode na maior |

Também ficam diferentes, sem teste próprio:

- `1d0` dá `error.noFaces`, e `1d-5` é lido como `1d` menos 5. O Dice Roller lê `-5` como o número de faces.
- `1d20 1d8` e `2(3)` dão erro aqui. No Dice Roller vale só o último.
- Um modificador ou uma condição em `1d66%` ou `1dS` dá erro aqui (`1d66%kh1` dá `error.modifiersRegular`, e `1dSkh1` dá `error.unknownModifier`). No Dice Roller são ignorados, e também depois de um número (`5>3`) ou de um parêntese com conta.
- Uma explosão com alvo rolado (`1d6!>1d6`) sorteia o alvo a cada conferência. No Dice Roller, o alvo é conferido duas vezes.
- `u` depois de `!`, com mais dados que faces: aqui nenhum dado é trocado, porque não há valores diferentes para todos. A regra do Dice Roller para desistir é outra.
- `4d6kh3` com `average` usa o `kh3` (10,5 com três dados). No Dice Roller, a média ignora o `kh3`. `1dS` e `1d66%` com `average` dão a média (10,5 e 38,5), e no Dice Roller eles rolam.
- O destaque: aqui vem dos dados que contam, e no Dice Roller o total é comparado com o máximo e o mínimo da fórmula.
- `diff`, nos dados narrativos, é dificuldade aqui. No código do Dice Roller, é proficiência.

## Paridade com o Roll20

### A regra

1. **Toda fórmula documentada pelo Roll20** funciona aqui, com o mesmo total, os mesmos dados mantidos e o mesmo destaque.
2. **Nunca um valor diferente, fora das extensões.** Se o Roll20 dá um valor e nós não damos o mesmo, o resultado aqui é um erro claro, e a escrita está na tabela de [recusas](#o-que-o-roll20-aceita-e-aqui-é-erro).
3. **Extensão só onde o Roll20 não entende a escrita:** ele recusa a fórmula ou a corta no meio e ignora o resto. Nenhuma extensão muda o sentido de algo que funciona lá.

Antes de acrescentar sintaxe, teste a escrita na [página de referência](https://help.roll20.net/hc/en-us/articles/360037773133-Dice-Reference) e registre a resposta em `extensions`, em [parity-roll20.json](../tests/fixtures/parity-roll20.json).

### Extensões e por que não conflitam

| Extensão | O que o Roll20 faz com a mesma escrita |
| --- | --- |
| `each`, `repeat`, `wild`, `min`, `max` e as funções futuras | recusa; no meio de uma conta, corta antes do nome |
| nomes: `dex`, `1d20+dex` | recusa no começo; `1d20+dex` vira `1d20` |
| `d%`, `1d%` | recusa; corta em `1` |
| `>=`, `<=` | corta: `3d6>=3` vale 3 |
| tabela de uma nota: `[[Armas]]`, `[[Armas#Dano\|2]]+1d6`, `repeat(3, [[Tesouro]])`, `{[[Armas]], 1d6}kh1` | recusa |
| tabela no meio de uma conta: `1d6+[[Armas#Dano]]`, `2d6*[[Armas]]` | corta: rola só os dados do começo |
| rolagem inline como faces ou alvo: `1d[[2d4]]`, `3d6>[[1+3]]` | não conferido no Roll20: a referência mostra a quantidade, `[[2d6]]d5` |
| alvo, quantidade ou faces rolados: `5d6>(1d6)`, `(1d4)d6` | corta |
| alvo decimal: `3d6>2.5`, `1d20cs>19.5` | corta |
| sinal no começo: `-1d6`, `+1d6` | corta: `-1d6` vale -1 |
| `r` e `ro` no mesmo dado: `4d6r1ro2` | corta |
| `f` longe do sucesso: `3d6>2dh1f1` | corta |
| `!!` num dado Fate: `4dF!!` | recusa |
| contar sobre um grupo interno: `{{3d6}k2}>4` | recusa |
| N opcional: `4d6kh` | corta: vale 4 |
| vários `k` ou `d`: `4d6dh1dl1` | recusa |
| vários `f`: `3d6>3f1f2` | corta |
| tipos misturados: `{1d6, 5}kh1`, `4d6>3+1d6`, `{5}>3` | recusa |
| sinal antes de parênteses ou de outro sinal, espaço antes de `(`: `-(1d6)`, `--1`, `floor (5.5)` | recusa |
| flags depois de `\|` | são do plugin Flex Dice Roller e nunca chegam ao motor |

"Corta" quer dizer que ele rola só o começo e descarta o resto em silêncio. Isso não é um recurso documentado, e sim o que acontece com uma escrita inválida.

Um nome **depois de um espaço** é o caso que poderia conflitar, porque o Roll20 documenta texto ali. Por isso `1d20+5 dex` é texto também aqui.

### O que o Roll20 aceita e aqui é erro

Nada disto é sintaxe documentada. São escritas que o Roll20 corta em silêncio, e o resultado quase sempre surpreende.

| Escrita | Roll20 | Aqui |
| --- | --- | --- |
| `1d6 [[Armas]]`, `1d6[[Armas]]` | corta: rola `1d6` | `error.unexpected`, na posição do `[` |
| `4d6 kh3`, `4d6 >3`, `1d20 d4`, `1d20+5 > 10` | ignora o que vem depois do espaço | `error.textLooksLikeDice` |
| `2d6+`, `2d6)`, `2(3)`, `1,5+2`, `2d6u`, `1.5d6`, `3d` | corta no ponto em que deixa de entender | o erro de cada caso |
| `1d20 + fogo`, com `fogo` desconhecido | rola só `1d20` | `error.unknownName` |
| `1d6,a`, `1d6a`, `1d6 {oi}`, `1d6 [x`, `2d6[Fogo]kh1` | corta ou ignora o resto | o erro de cada caso |
| `4d6sd1` | ordena e conta os dados iguais a 1 | `error.unknownModifier` |
| `4d6sdl1`, `5d3mt2f1`, `3d6k1.5` | corta | o erro de cada caso |
| `1d20cs`, sem alvo | ignora o `cs` | `error.conditionNumber` |
| alvo negativo num dado Fate: `4dF>-1`, `4dFr=-1` | corta | `error.conditionNumber` |
| `6d4!!3!` (duas explosões) | aceita | `error.repeatedModifier` |
| `1e3` | 1000 | `error.unexpected` |
| `1d0` | 0 | `error.noFaces`; a própria referência pede 1 face ou mais |
| `1/0`, `5%0`, `(0-1)**0.5`, mesmo no meio da conta: `{1d6/(0*1)}>3` | `Infinity` ou `NaN`, e a conta segue | `error.divZero`, `error.notFinite` |
| explosão ou rerrolagem sem fim | para sozinho | `error.tooManyDice` |

**Dois defeitos do Roll20 não foram copiados,** e são a única exceção à regra 2: `5--2` dá 0 lá e 7 aqui, e `-2**2` dá 0 lá e -4 aqui.

### Fora do escopo

Recursos da mesa virtual, não da notação: `?{...}`, `@{...}`, `%{...}`, `#macro`, `&{...}`, `/roll`, `/gmroll` e roll templates.

O `[[...]]` do Roll20 é a rolagem inline, lida aqui como [rolagem inline](#rolagem-inline) quando o texto de dentro é uma fórmula, e como [tabela](#tabelas) nos outros casos. A escrita que o Roll20 aceita (`[[fogo] 1d6`, um rótulo que não fecha) continua valendo como no Roll20.

### O que não deu para observar

A caixa de testes marca os críticos de cada dado, mas não a cor do resultado. A regra das cores vem do texto da referência, que não diz se um dado **descartado** conta. Aqui não conta: em `2d20kh1` com 17 e 1, não há destaque.
