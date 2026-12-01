# Painel independente de Natal — modo de demonstração

## Resultado e limites
Projeto novo, estático e local, em modo de demonstração explícito. As sete categorias e os nomes de itens visíveis foram usados como referência; categorias sem itens legíveis na referência atual (Sobremesas e Café da manhã) aparecem vazias.

- Estado inicial sem escolhas, nomes de pessoas, histórico ou registros.
- As caixas de marcação são apenas controles de teste temporários na página; nada é salvo, enviado ou compartilhado. Ao recarregar, a tela volta limpa.
- Não existe integração, SDK, endpoint, chave, dado de autoria, URL de acesso do painel de referência nem código/ação Pix.
- Nenhuma escrita foi feita ao painel original; nada foi publicado e nenhum repositório foi criado.
- O HTML/CSS/JS foi escrito do zero. Não foram copiadas imagens ou código da referência/prévia.

## Estrutura
- `index.html` — interface responsiva independente, estilos e lógica local efêmera.
- `data.json` — categorias, itens, modo e estado inicial vazio. O HTML incorpora a mesma lista para abrir diretamente sem dependências.
- `README.md` — este documento.

## Categorias preservadas
Comida; Bebidas; Sobremesas; Frutas; Produtos de Limpeza; Descartáveis; Café da manhã. Os itens de referência foram transcritos sem nomes de pessoas, participantes, escolhas, quantidades de participantes ou estados marcados.

## Teste
Abra `index.html` por um servidor HTTP local. Confirme a faixa de aviso de demonstração, selecione cada uma das sete abas, marque um item (somente teste), recarregue e confirme que a seleção desaparece. Não publicar sem uma decisão posterior e sem confirmação explícita de sincronização/compartilhamento e de destino de pagamento.
