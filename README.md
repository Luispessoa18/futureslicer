# Adaptive Slicer Studio 0.3

Abra Adaptive-Slicer.html no Chrome ou Edge com WebGL 2. Não requer instalação. O exemplo Ponte e aba abre fatiado na camada 61. Use Ir para ponte para ver a seção isolada de cima. Use Só suporte para exibir a estrutura completa. A legenda vermelha indica a necessidade original, mesmo depois de gerar suportes. Viagens ficam ocultas até ativar o botão. Após mudar parâmetros, clique em Fatiar modelo.

## Planejamento
O motor intercepta cada extrusão com a seção inferior recuada em 20% da largura do bico. Busca âncoras de ao menos uma largura em cada ponta e testa preenchimento X e Y, penalizando falta de apoio. A seção anterior representa a silhueta, não a ocupação exata do infill. Linhas longas podem ser divididas. O alcance de ponte é estimado sobre o vão com recuo. A velocidade de ponte é limitada a 20 mm/s, o balanço a 22 e o suporte a 28. O volume usa a mesma aproximação de seção prensada para todas as linhas. As primeiras e últimas três camadas e as três a partir de uma mudança de seção recebem preenchimento sólido. Isso pode tornar curvas inteiramente sólidas.

Palitos usam alvos em grade e anéis de 12 lados. Com bico 0,6 mm o corpo externo nominal mede 1,90 mm, a base inicial 2,92 mm e a ponta 0,88 mm. A ponta curta pode acumular material. As dimensões efetivas dependem da extrusão. O eixo fica vertical ou desloca a base dentro do ângulo definido a partir da vertical, até 30°. Árvore tenta juntar pares vizinhos em Y e usa palitos individuais quando não consegue. Plano une células projetadas, recorta obstáculos e cria contorno e linhas internas. Folga Z em camadas inteiras. Uma camada a 0,2 mm deixa 0,2 mm de separação nominal. Suportes partem da mesa. Sem edição individual nesta versão.

## Exportação
Exportar G-code abre o painel PLA. Confira as configurações antes de confirmar. A altura fatiada pode chegar a 250 mm e arredonda a altura do STL para a próxima camada inteira quando necessário. A exportação exige margem de 5 mm, velocidade até 100 mm/s e vazão até 10 mm³/s. Áreas identificadas sem alvo resolvido bloqueiam o arquivo executável. O estudo comentado serve para leitura. Não retire os comentários para imprimir.

O arquivo para Klipper usa M190, G28, G90, M83, M220/M221 em 100%, M204 S600, viagem em Z5 e M109. Ventoinha a partir da quarta camada. Retração a 20 mm/s em viagens de pelo menos 3 mm. Ao terminar sobe 5 mm e desliga aquecedores e ventilação de peça. Sem purga, estacionamento, carga de malha, restauração da aceleração anterior ou conexão com a máquina. A prévia omite a rotina inicial e final e não simula retrações. Tempo ideal sem aceleração, Z ou aquecimento.

Não há certificação de malha, colisões, estabilidade, cobertura integral, capacidade de ponte ou remoção. Detalhes finos e superfícies internas podem ser perdidos. Confira o arquivo em visualizador independente e valide perfil, origem, folgas, PID, fixação e nivelamento antes de qualquer ensaio. Não execute com folga mecânica ou temperatura oscilante. Testado somente por software. Limites de 30 MB, 500 mil faces e orçamentos de análise geométrica.

## Desenvolvimento
Node 22+, npm ci, npm test, npm run build. Para testar o HTML use Python com Playwright e defina CHROMIUM com o caminho do navegador antes de executar python test.py. Three.js, Clipper, JavaScript e Web Worker local. engine.js gera movimentos [X inicial, Y inicial, X final, Y final, Z, tipo, velocidade, E relativo]. Tipos de 0 a 6 na ordem da legenda. supports.js planeja apoio e classifica pontes. klipper.js valida e exporta. PRD.md descreve o escopo futuro.
