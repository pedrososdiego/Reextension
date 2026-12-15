# Reescritor Profissional (Gemini)

Extensão Chrome/Edge (Manifest V3) que mostra um ícone ✨ ao lado do campo de texto em foco e sugere uma versão reescrita de forma profissional usando o Gemini.

## Instalar
1. Abra `chrome://extensions` (ou `edge://extensions`) e ative o **Modo do desenvolvedor**.
2. Clique em **Carregar sem compactação** e escolha esta pasta (`reescritor-profissional`).
3. A página de opções abre sozinha: cole sua chave do Gemini (https://aistudio.google.com/apikey), clique em **Testar chave** e depois em **Salvar**.

## Usar
- Digite num `textarea`, `input` de texto ou editor `contenteditable` (Gmail, LinkedIn, Slack web, Jira...).
- Ao passar de 15 caracteres, aparece o ícone no canto do campo. Clique nele.
- No painel: troque o tom, edite a sugestão, **Gerar outra**, **Copiar** ou **Substituir**.
- Se houver texto **selecionado**, só a seleção é reescrita.
- Atalho: **Alt+Shift+R**. Também há o item "Reescrever de forma profissional" no menu do botão direito.
- **Substituir** usa a inserção nativa do navegador, então **Ctrl+Z** desfaz.

## Arquivos
| Arquivo | Função |
|---|---|
| `manifest.json` | Permissões, scripts, atalho |
| `background.js` | Chama a API do Gemini (a chave nunca vai para a página) e monta o prompt |
| `content.js` | Ícone, painel (Shadow DOM, sem conflito de CSS) e substituição do texto |
| `options.html/js` | Chave, modelo, tom padrão, idioma, sites bloqueados |

## Personalizar
- Tons e regras do prompt: `TONES` e `buildPrompt()` em `background.js`.
- Modelo: campo "Modelo" nas opções (padrão `gemini-2.5-flash`).

## Observações
- O texto do campo é enviado ao Google (API do Gemini) só quando você clica no ícone.
- Campos de senha nunca recebem o ícone. Use "Não mostrar nestes sites" para bancos ou sistemas sensíveis.
- Para distribuir a um time, o ideal é trocar a chave individual por um backend próprio que guarde a chave e chame o Gemini.
