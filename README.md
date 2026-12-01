# Painel independente de Natal — preparação local de imagens

## O que esta cópia faz (e não faz)

Esta é uma cópia de desenvolvimento local, derivada da prévia `natal-definitivo-novo`. Preserva as sete categorias, itens e avisos do modo de demonstração. O estado começa vazio; caixas marcadas são apenas teste temporário e não são salvas, enviadas nem sincronizadas. Não conecta banco de dados, não grava escolhas e não contém segredos, integração de pagamento ou links para Drive. Nada foi publicado.

As imagens são opcionais e configuradas separadamente por item em `images.json`; por enquanto nenhum item aponta para imagem. Cada item mantém uma chave derivada da categoria e do nome normalizados (sem acentos), independente da ordem da lista. Se o texto de um item mudar, preserve a chave já usada ou atualize a entrada correspondente no manifesto.

## Configurar imagem depois

1. Coloque um arquivo local em `assets/images/` (pasta reservada para esses arquivos).
2. Em `images.json`, localize a chave do item, como `frutas/melancia`, e defina `src` para um caminho relativo como `assets/images/melancia.webp`. `alt` é o texto alternativo acessível.
3. Use somente caminhos locais dentro de `assets/images/`. O código rejeita caminhos absolutos, externos, com `..`, query/hash ou protocolo. Não use links privados do Drive.
4. Se o caminho estiver vazio, a página mostra “Imagem opcional não configurada”; se um arquivo indicado não carregar, mostra “Imagem indisponível”.

Os caminhos são relativos à página e ao projeto, sem `/` inicial, para funcionar em hospedagem sob subcaminho (por exemplo, GitHub Pages de um repositório). O preparo não define serviço de hospedagem nem política de capacidade: armazenamento, largura de banda, limite de tamanho e custos dependem do destino escolhido. Otimize imagens antes de adicioná-las e confirme esses limites antes de publicar.

## Arquivos

- `index.html` — interface e lógica local, incluindo carregamento do manifesto e fallback.
- `data.json` — categorias/itens preservados e estado inicial vazio.
- `images.json` — mapa separado de chaves estáveis, caminhos opcionais e textos alternativos.
- `assets/images/` — diretório local reservado para imagens futuras (sem imagens incluídas).

## Testar localmente

Sirva esta pasta por HTTP (o carregamento de `images.json` usa `fetch`, então não abra por `file://`). Verifique as sete abas e avisos; as categorias vazias continuam vazias. Para testar fallback de erro, configure temporariamente um caminho inexistente permitido em `images.json`, recarregue e confirme “Imagem indisponível”; depois restaure `src` vazio. Marque uma caixa e recarregue: a seleção desaparece. Esta preparação não autoriza publicação nem conexão a armazenamento/serviços.
