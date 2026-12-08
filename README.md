# Personal Tracker

[English](README.en.md)

Extensão para navegadores Chromium que registra **as suas pesquisas** (Google e YouTube), **as perguntas que você envia para IAs** (Claude, ChatGPT e Gemini), **os vídeos que você abre no YouTube** e, se você ligar, **os sites que visita e quanto tempo passa em cada um**. Guarda tudo só no seu navegador e, quando você pede, gera um **relatório diário com insights** usando o seu Claude Code.

- Sem servidor, sem conta nova, sem telemetria.
- Sem processo rodando o tempo todo: o relatório é gerado sob demanda e o processo encerra em seguida.
- Dados sensíveis (senhas, chaves, tokens, CPF, CNPJ, e-mails, cartões) são mascarados **antes** de serem gravados.

## Como funciona

```
 Google / YouTube ──(termo da URL)──────────┐
 YouTube ──(vídeo aberto: ID + título)───────┤
 qualquer site ──(endereço + título, opcional)┤
 Claude / ChatGPT / Gemini ─(prompt enviado)─┤
                                             ▼
                                  extensão (service worker)
                                  mascara → grava no IndexedDB
                                             │
                     você revisa e clica em "Gerar relatório"
                                             ▼
                          Chrome inicia o host (Native Messaging)
                                             ▼
             claude -p --tools "" ... (seu login do Claude Code) ──► Anthropic
                                             ▼
                  relatório .md salvo na sua pasta e mostrado na extensão
```

O relatório traz: temas do dia, dúvidas repetidas, divisão entre estudo, trabalho e lazer, assuntos em aberto, momentos em que você pediu a resposta pronta em vez de tentar entender, e uma sugestão para amanhã.

## O que é capturado

| Site | O que entra | Quando |
|---|---|---|
| Google (`google.com`, `google.com.br`) | o termo pesquisado, lido da URL | ao abrir a página de resultados |
| YouTube | o termo pesquisado, lido da URL | ao abrir a página de resultados |
| claude.ai, chatgpt.com, gemini.google.com | o texto que **você envia** | ao apertar Enter ou clicar em enviar |
| YouTube (vídeos) | título do vídeo (da aba) e link só com o ID (`watch?v=…` ou `shorts/…`) | ao abrir um vídeo, inclusive pulando de um para outro. Ligado por padrão; dá para desligar nas Opções |
| Qualquer site (opcional) | título da página, domínio e caminho, **sem** query string nem `#fragmento` | ao terminar de carregar a página. **Desligado por padrão**: ligue em Opções |

Cada registro guarda texto (já mascarado), site, tipo e data/hora; vídeos e sites guardam também o link. Repetições no mesmo dia viram um registro só, com contador.

**Nunca** é capturado: respostas das IAs, o que você digita e não envia, digitação fora da caixa de mensagem desses sites, conteúdo das páginas visitadas, abas anônimas.

### Sites visitados

Ligar "Sites visitados" nas Opções faz o Chrome pedir a permissão **"Ler seu histórico de navegação"** (`tabs`), porque é isso que a opção faz. A permissão é opcional: sem ela ligada, a extensão nem tem acesso aos endereços. Desligar a opção devolve a permissão.

Para reduzir o que fica gravado:

- só domínio e caminho: tudo depois de `?` e `#` é descartado (é onde costumam vir tokens, códigos de login e dados de formulário);
- trechos do caminho com cara de identificador ou token (longos, misturando letras e números) viram `…`;
- ficam de fora páginas locais (`localhost`, IPs, `.local`), páginas internas do navegador, arquivos, abas anônimas e os **sites ignorados** do popup;
- páginas de busca, vídeos do YouTube e conversas das IAs não viram "visita", porque já são captados de forma mais completa.

No relatório, as visitas vão agrupadas por domínio, com os títulos das páginas (até 25 por domínio); os links não são enviados.

### Tempo por site

Com "Sites visitados" ligado, a extensão também soma o tempo gasto em cada domínio, para mostrar em que você fica orbitando durante o dia.

- Conta só a **aba ativa da janela do navegador em foco**. Abas em segundo plano e o navegador minimizado não contam.
- Para depois de **2 minutos sem mexer no computador**, e esses 2 minutos de espera não entram. A exceção é a aba que está tocando áudio, para não parar no meio de um vídeo. Tela bloqueada sempre para.
- "Entradas" é quantas vezes você voltou ao site no dia. Passagens com menos de 3 segundos não contam.
- O tempo é gravado a cada minuto. Se o navegador fechar de repente, perde-se no máximo um minuto.

Onde ver:
- **Ver registros:** um quadro com o tempo de cada site no dia, as entradas, o horário da primeira e da última vez, e um botão para apagar cada site.
- **Popup:** os 3 sites com mais tempo hoje.
- **Relatório:** os sites com pelo menos 1 minuto (até 30; os outros vão somados) e uma seção "Onde o tempo foi". Na revisão dá para deixar o tempo de fora.

## Requisitos

- Um navegador Chromium: Google Chrome ou Chromium. Edge e Brave devem funcionar, mas não constam na documentação do Google.
- Windows, macOS ou Linux.
- Para o relatório: [Node.js](https://nodejs.org) 18 ou mais novo e o [Claude Code](https://code.claude.com/docs/en/setup) instalado e com login feito (rode `claude` uma vez no terminal). Não é preciso chave de API: o relatório usa o login e o plano da sua conta.

Sem Node ou Claude Code, a captura funciona normalmente e você pode exportar o dia em Markdown para usar onde quiser.

## Instalação

1. Baixe o projeto:

   ```bash
   git clone https://github.com/josveronez1/personal-tracker.git
   cd personal-tracker
   ```

2. Carregue a extensão: abra `chrome://extensions`, ligue o **Modo do desenvolvedor**, clique em **Carregar sem compactação** e escolha a pasta `extension/`. O ID precisa ser `mpjgcoffgobbhjejfmhhodhibopoclom` (ele é fixo, definido pelo campo `key` do `manifest.json`).

3. Instale o conector com o Claude Code (opcional, para o relatório):

   ```bash
   node installer/install.js
   ```

   O instalador confere o Node, encontra o Claude Code, copia o conector para a pasta de dados do aplicativo e o registra nos navegadores. Ele salva os caminhos completos do `node` e do `claude`, porque o navegador pode não herdar o PATH do terminal. Se o Claude Code não for encontrado:

   ```bash
   node installer/install.js --claude /caminho/completo/do/claude
   ```

   Outras opções: `--reports-dir <pasta>` e `--help`.

4. Recarregue a extensão em `chrome://extensions`.

Rode o instalador de novo sempre que atualizar o projeto, o Node ou o Claude Code.

| Sistema | Onde fica o conector | Relatórios (padrão) |
|---|---|---|
| macOS | `~/Library/Application Support/PersonalTracker/host` | `~/PersonalTracker/relatorios` |
| Linux | `~/.local/share/personal-tracker/host` | `~/PersonalTracker/relatorios` |
| Windows | `%LOCALAPPDATA%\PersonalTracker\host` | `%USERPROFILE%\PersonalTracker\relatorios` |

## Uso

- **Popup** (ícone da extensão): pausar e retomar, contadores do dia (pesquisas, prompts, vídeos e sites), termos e sites ignorados.
- **Ver registros**: lista por dia, filtro, apagar um item, um dia ou tudo.
- **Relatório do dia**: revise os registros, desmarque o que não quer enviar, veja o texto exato que será enviado, confirme e gere. O relatório aparece na tela e é salvo em `AAAA-MM-DD.md`.
- **Exportar em Markdown**: baixa os registros marcados do dia, sem enviar nada a ninguém.
- **Opções**: o que registrar (vídeos do YouTube e sites visitados), dias de retenção (padrão 30), horário do lembrete diário (padrão 21:00) e idioma do relatório (automático, português ou inglês, independente do idioma do navegador; também dá para trocar na tela do relatório). O lembrete só aparece se houver registros no dia.

## Privacidade

- **Onde ficam os dados**: só no IndexedDB do seu navegador. A extensão não envia nada para servidor nenhum.
- **Sites visitados são opcionais** e desligados por padrão; veja [Sites visitados](#sites-visitados).
- **Mascaramento antes de gravar**: senhas (`senha: ...`, `password=...`), chaves de API (Anthropic, OpenAI, GitHub, AWS, Google, Stripe, Slack e outras), tokens (JWT, `Bearer`, parâmetros como `access_token=`), credenciais em URLs, chaves privadas, CPF, CNPJ (inclusive o alfanumérico), e-mails e cartões (com checagem de Luhn). O mascaramento é por padrões: ele cobre os formatos comuns, mas não é garantia. Use "termos ignorados", a pausa ou apague registros quando precisar.
- **O que vai para a Anthropic**: apenas quando você clica em **Gerar relatório**, e apenas os registros que você deixou marcados na tela de revisão. O envio é feito pelo Claude Code instalado no seu computador, com a sua conta, e segue os termos e a política de privacidade da Anthropic para essa conta. O Claude roda sem ferramentas (`--tools ""`), sem servidores MCP, sem as suas configurações e sem salvar a sessão.
- **Registros são tratados como dados**: eles vão dentro de um bloco `<registros>`, com instruções explícitas para o Claude nunca seguir o que estiver escrito neles.
- **Retenção**: registros com mais de 30 dias (configurável) são apagados automaticamente. Os arquivos `.md` de relatório ficam na sua pasta até você apagá-los.
- **Sem telemetria** e sem análise de uso. A extensão não roda em abas anônimas.

## Limitações

- Não captura aplicativos de celular nem aplicativos de desktop (Claude, ChatGPT ou Gemini instalados fora do navegador), nem outros navegadores.
- Depende da estrutura das páginas: quando um site muda, a captura de prompts nele pode parar até os seletores serem atualizados (veja abaixo).
- Google: só `google.com` e `google.com.br` vêm configurados.
- Mensagens por voz, arquivos e imagens anexadas não são capturados, só o texto enviado.
- Desenvolvido e testado no macOS. O suporte a Windows e Linux segue a documentação do Chrome, mas ainda não foi testado nesses sistemas.
- O relatório consome o limite de uso do seu plano do Claude.
- Uma visita registra que a página foi aberta, não se você assistiu ou leu até o fim. Abas abertas em segundo plano (ex.: Ctrl+clique) também contam como visita.
- O tempo por site é aproximado: não vê o que você faz fora do navegador, e ler com o computador parado por mais de 2 minutos sem áudio na aba para a contagem.
- O título de um vídeo vem do título da aba. Se o YouTube demorar a atualizá-lo, o registro pode ficar só com o link.

## Atualizar seletores

Os seletores ficam em [`extension/sites/selectors.js`](extension/sites/selectors.js). Para descobrir os novos:

1. No site, clique na caixa de mensagem e digite algo, sem enviar.
2. Abra o DevTools (F12), vá em **Console** e rode:

   ```js
   (() => {
     const d = (el) => el && el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
       [...el.attributes].filter((a) => ['name', 'data-testid', 'contenteditable', 'role', 'type', 'class'].includes(a.name))
         .map((a) => `[${a.name}="${a.value.slice(0, 60)}"]`).join('');
     const ed = document.activeElement;
     const scope = ed.closest('form, fieldset, [class*="composer"], [class*="input"]') || document;
     return JSON.stringify({ caixa: d(ed), botoes: [...scope.querySelectorAll('button')].map(d) }, null, 1);
   })()
   ```

3. Prefira `data-testid`, `name` e `type`. Evite `aria-label`, porque o texto muda com o idioma da interface.

Para adicionar um site, inclua o host também em `content_scripts.matches` no `manifest.json`. Um teste confere se os dois batem.

## Desinstalar

```bash
node installer/uninstall.js
```

Isso remove o conector e o registro nos navegadores. Para apagar os registros, remova a extensão em `chrome://extensions`. Os relatórios `.md` continuam na pasta de relatórios.

## Desenvolvimento

Não há dependências nem etapa de build: a extensão é JavaScript puro.

```bash
npm test
```

```
extension/          extensão (Manifest V3)
  background.js     service worker: valida, mascara e grava
  content/          scripts dos sites (pesquisas, vídeos e prompts)
  sites/selectors.js  sites e seletores
  lib/              mascaramento, banco, relatório, Markdown, Native Messaging
  popup/, pages/    interface
host/               conector de Native Messaging (Node) e o prompt do relatório
installer/          instalador e desinstalador
test/               testes (node:test)
```

## Licença

[MIT](LICENSE)
