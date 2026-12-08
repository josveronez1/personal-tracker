// Configuração dos sites capturados.
//
// Este arquivo é carregado de três jeitos: como content script clássico, como
// import de efeito colateral no service worker e nos testes do Node. Por isso
// ele não usa import/export: só define globalThis.PT_SITES.
//
// Ao adicionar um host aqui, adicione também o padrão correspondente em
// "content_scripts.matches" do manifest.json (há um teste que confere isso).

globalThis.PT_SITES = Object.freeze({
  // Pesquisas: o termo é lido da URL, nada da página é lido.
  search: [
    {
      id: 'google',
      label: 'Google',
      hosts: ['www.google.com', 'www.google.com.br'],
      path: '/search',
      param: 'q'
    },
    {
      id: 'youtube',
      label: 'YouTube',
      hosts: ['www.youtube.com', 'm.youtube.com'],
      path: '/results',
      param: 'search_query'
    }
  ],

  // Vídeos assistidos. O ID vem da URL (/watch?v=ID ou /shorts/ID) e o
  // título vem do título da aba; nada mais da página é lido.
  videos: [
    {
      id: 'youtube',
      label: 'YouTube',
      hosts: ['www.youtube.com', 'm.youtube.com'],
      titleSuffixes: ['- YouTube'],
      genericTitles: ['YouTube']
    }
  ],

  // Prompts para IAs. Só o texto que o usuário envia é lido, no momento do
  // envio (Enter ou botão de enviar). Respostas nunca são lidas.
  //   composer:   caixa onde o usuário escreve
  //   sendButton: botão de enviar
  // Evite seletores por aria-label: o texto muda com o idioma da interface.
  // Inspecionado em 2026-12-07 (veja "Como atualizar seletores" no README).
  prompts: [
    {
      id: 'claude',
      label: 'Claude',
      hosts: ['claude.ai'],
      composer: ['[data-testid="chat-input"]'],
      sendButton: ['[data-testid="chat-input-send"]']
    },
    {
      id: 'chatgpt',
      label: 'ChatGPT',
      hosts: ['chatgpt.com'],
      composer: ['textarea[name="prompt"]'],
      sendButton: ['form button[type="submit"]']
    },
    {
      id: 'gemini',
      label: 'Gemini',
      hosts: ['gemini.google.com'],
      composer: ['rich-textarea .ql-editor[contenteditable="true"]'],
      sendButton: ['.send-button button', 'button.send-button']
    }
  ]
});
