# Adaptive Slicer Studio — PRD e arquitetura técnica

**Versão:** 1.0 — plano de implementação | **Idioma:** português | **Máquina inicial:** Anycubic Vyper + Klipper

## 1. Visão e objetivos

Construir um slicer FDM independente, com motor próprio de geometria, geração de trajetórias e G-code. Não depender de CuraEngine, OrcaSlicer ou PrusaSlicer para executar o fatiamento. O diferencial é decidir como depositar material localmente, considerando sustentação, geometria, vazão, temperatura, ventilação direcional e limites da máquina. O motor deve nascer preparado para trajetórias XYZ não planares, suportes procedurais editáveis e múltiplos perfis de impressoras.

Objetivos: reduzir deformações de overhangs e bridges; diminuir suportes e desperdício; preservar tolerâncias e resistência; melhorar produtividade sem exceder limites calibrados; visualizar e justificar cada otimização; permitir edição manual precisa de suportes e cortes; integrar com Klipper sem modificar inicialmente o firmware.

Não prometer simulação exata do polímero ou impressão sem suportes universal. Toda otimização física precisa de validação experimental. O modo convencional planar é sempre uma alternativa segura quando uma estratégia experimental não for validável.

## 2. Arquitetura e tecnologias

- Desktop: Electron, React, TypeScript, Three.js/WebGL, Web Workers. Interface local; backend pode também funcionar em modo web local.
- Backend: Python 3.11+, FastAPI, Pydantic, SQLite, fila local de jobs com subprocessos, sem Redis. Cancelamento e progresso por WebSocket; arquivos grandes em armazenamento local.
- Geometria: Trimesh para importação e interseções iniciais, NumPy, Shapely/GEOS para polígonos e índices espaciais, SciPy para otimização; Clipper2 opcional via binding validado. Numba para kernels numéricos após profiling; Rust/C++ apenas em gargalos.
- Integração: Moonraker HTTP/WebSocket; Klipper nativo; adaptador Marlin futuro.
- Testes: pytest, testes de propriedades e regressão, golden files, Playwright para interface; benchmark de geometria e memória.
- Distribuição: aplicativo Windows/Linux inicialmente, build reproduzível e versões de dependências fixadas; sem exigir GPU dedicada. Licenças de dependências auditadas antes de distribuição; código próprio com licença a definir.

```mermaid
flowchart TD
 A[Editor 3D e projeto] --> B[Malha e reparo]
 B --> C[Planejamento de camadas e regiões]
 C --> D[Suportes e cortes]
 D --> E[Gerador de trajetórias planar e não planar]
 E --> F[Otimização adaptativa geométrica e física]
 F --> G[Simulador e validador]
 G --> H[Preview e comparação]
 G --> I[Exportador G-code]
 I --> J[Moonraker e Klipper]
 J --> K[Telemetria e calibração]
 K --> F
```

A geometria planejada e o estado de impressão são separados. O simulador, o preview e o exportador consomem a mesma representação intermediária (IR), evitando divergências. O motor roda localmente no PC/servidor; o Orange Pi fica dedicado ao Klipper/Moonraker. Visão computacional futura pode usar a RTX 3060.

## 3. Experiência do usuário

Abas: Preparar, Suportes, Cortar, Adaptativo, Visualizar, Calibrar, Impressora. Painel simples e avançado. Importar STL/OBJ/3MF (3MF completo em etapa posterior), definir unidades, mover, girar, escalar, espelhar, duplicar, organizar mesa, selecionar objetos e perfis por objeto/região. Histórico undo/redo e autosave. Projeto salvo com malhas originais, transformações, modificadores, suportes, perfil e versão do motor. Exportação STL/3MF de geometria quando aplicável e G-code de impressão.

Preview 3D: camadas, intervalo de movimentos, reprodução do bico, extrusão real planejada, travel/retração, ordem, largura, altura, velocidade comandada/estimada, vazão, fluxo, ventilação, aceleração, temperatura alvo/estimada, sustentação, risco, suportes, colisões e mudanças não planares. Seleção de trajetória abre valores e motivo da decisão. Comparação baseline × adaptativo com métricas de tempo, material, volume de suporte e regiões críticas; estimativas claramente identificadas.

## 4. Motor geométrico próprio

1. Importar malha triangular em mm; validar dimensões, normais, manifold, faces degeneradas, auto-interseções e componentes desconectados. Reparos automáticos limitados e reportados; impedir exportação de casos ambíguos.
2. Intersectar triângulos com planos Z (amostragem no interior da camada); indexar triângulos por faixa Z; tratar vértices coplanares, tolerâncias, segmentos duplicados e contornos abertos.
3. Reconstruir loops, hierarquia de ilhas/furos e polígonos robustos. Usar precisão geométrica consistente e tolerância em mm; não preencher cavidades indevidamente.
4. Gerar paredes por offsets internos (centro da primeira linha a meia largura da borda); tratar colapsos, paredes finas e gap fill. Posteriormente medial axis e largura variável estilo Arachne, com implementação própria.
5. Separar paredes, skin superior/inferior, infill, regiões de bridge e interface de suporte. Calcular skin por diferenças de camadas adjacentes e espessura sólida em mm. Infill por clipping de linhas alternadas; evoluir para grid, triangular, honeycomb, gyroid, lightning, concêntrico e densidade espacial variável.
6. Planejar costura, continuidade, deslocamentos, retração, Z-hop, ordem das ilhas e redução de cruzamentos. Adesão: skirt, brim, raft opcional. Modificadores de densidade, paredes, velocidade, temperatura e suporte por volume.
7. Construir representação do material depositado e validar cobertura, sobreposição, lacunas e limites da peça.

## 5. Representação intermediária (IR)

Cada trajetória possui segmentos com XYZ arbitrários, tipo, objeto, região, altura e largura locais, volume de extrusão, velocidade, aceleração, ventilação, temperatura alvo, dependências, sustentação, direção de apoio, span de bridge, risco, tolerância e motivo de alteração. As trajetórias têm IDs estáveis para rastrear edição e preview. Separar deposição, deslocamento, retração, comandos de estado e macros. Unidades explícitas: mm, mm/s, mm/s², mm³/s, °C, segundos.

```json
{
  "id": "path-82-13", "object_id": "part-1", "layer": 82,
  "feature": "WALL_OUTER", "mode": "planar",
  "segments": [{"start": [10, 20, 19.68], "end": [12, 20, 19.68],
    "width_mm": 0.62, "height_mm": 0.24, "volume_mm3": 0.273,
    "support_ratio": 0.38, "speed_mm_s": 35, "flow_factor": 0.96,
    "fan_percent": 100, "temperature_target_c": 215,
    "acceleration_mm_s2": 800, "risk_score": 0.72,
    "reason": ["LOW_SUPPORT"]}], "depends_on": ["path-82-12"]
}
```

Exemplo ilustrativo: valores reais calculados e validados. Armazenar trilhas extensas em formato binário compactado com metadados JSON; não enviar milhões de objetos JSON ao frontend. Diferenciar parâmetros desejados, comandados e efetivamente medidos.

## 6. Sustentação geométrica e overhangs

Construir mapa da ocupação real a partir das linhas extrudadas, incluindo infill e suportes, e não simplesmente usar a silhueta STL da camada anterior. Para modo planar, representar pegada de extrusão como segmento com buffer de meia largura, união ou grade espacial/índice híbrido. Estimar `support_ratio = area(pegada ∩ material_inferior)/area(pegada)` localmente. Para não planar, consultar superfície de material abaixo e vizinhança 3D. Avaliar discretização com testes de convergência; dividir trajetórias longas em trechos adaptativos sem gerar comandos excessivos.

Classificação inicial parametrizável: 75–100% apoiado; 50–75% leve; 25–50% crítico; abaixo de 25% analisar bridge, ancoragem lateral ou suporte. Não classificar toda região sem apoio como bridge. Primeira camada sobre mesa é caso especial. Manter mapa do material recém-depositado na mesma camada e estimativa do tempo de resfriamento.

### Ancoragem progressiva e compensação

- Determinar direção de maior sustentação por análise local da interseção/distância ao material inferior.
- Gerar paredes/linhas na ordem mais sustentada → menos sustentada, criando apoio lateral. Usar grafo de dependências e ordenação topológica; preservar continuidade e costura quando possível.
- Permitir linhas de ancoragem e subdivisão local da largura; evitar criar material fora da geometria ou fechar furos. Avaliar área não preenchida e sobreposição antes de aceitar.
- Compensação XY opcional para dentro da região suportada, inicialmente 0,02–0,15 mm como faixa experimental, limitada à tolerância do usuário. Redistribuir volume quando necessário; nunca deslocar indiscriminadamente todo o perímetro.
- Ajustar velocidade, fluxo, ventilação, aceleração e tempo de resfriamento por região. Fluxo neutro por padrão; diminuir somente conforme calibração (redução excessiva prejudica adesão).
- Se não houver estratégia validada, inserir suporte ou sinalizar necessidade de intervenção.

## 7. Bridges inteligentes

Detectar regiões suspensas e procurar ancoragem em ambas as extremidades. Avaliar direções candidatas, comprimento máximo/médio dos vãos, área de ancoragem, ventilação direcional e continuidade. Preferir menor vão com âncoras robustas, não somente a menor distância geométrica. Estender linhas sobre região sólida dentro da peça; medir a ancoragem efetiva.

Gerar estratégia específica por ponte: linhas contínuas, orientação otimizada, fluxo e velocidade calibrados, resfriamento antecipado; experimentar deposição espaçada inicial seguida de preenchimento intermediário quando os caminhos não colidirem. Vãos além da capacidade calibrada recebem suporte. Bridge usa modelo de seção de filamento suspenso específico; não aplicar cegamente fórmula de linha prensada.

## 8. Sistema avançado de suportes e edição manual

Suportes são entidades procedurais editáveis, independentes da malha original. Inspirar-se no sistema web anterior de suportes finos mencionado pelo usuário, sem presumir acesso ao seu código. Permitir importação/reaproveitamento desse algoritmo futuramente por interface `SupportGenerator`.

### Tipos de suporte

- Normal: linhas, grade, zigue-zague, paredes e densidade ajustável; interface densa opcional.
- Árvore/orgânico: ramos afunilados, união de galhos, desvio de obstáculos, troncos e base.
- Colunas finas (micro-support): hastes isoladas, seção circular/poligonal, diâmetro ou largura de uma linha calibrada, ponta de contato, base alargada e reforço conforme altura.
- Colunas inclinadas, treliças e escoras diagonais; limite de inclinação imprimível e verificação de flambagem heurística.
- Suporte híbrido: microcolunas em pontos críticos + interface local + suporte normal/árvore onde necessário.
- Suporte manual por ponto, linha, região pintada ou volume; bloqueadores e regiões forçadas; apenas na mesa ou também sobre a peça.
- Suportes solúveis e materiais diferentes: extensão futura para MMU/múltiplas extrusoras, com purge e distâncias específicas.

### Microcolunas e contato

Configurar diâmetro de corpo/base/ponta, número de linhas, altura de ponta, distância Z superior/inferior, folga XY, densidade e espaçamento, interface, inclinação, reforço lateral e brim. Testar hastes de uma linha e duas linhas conforme bico e material; valores nunca inferiores ao limite físico calibrado. Colunas altas exigem base estável, reforço ou diâmetro maior. Uma ponta fina não deve implicar corpo estruturalmente insuficiente. Contato mínimo deve ser calculado a partir da carga/área a sustentar, não apenas de pontos aleatórios.

Algoritmo: detectar superfícies críticas → agrupar regiões → amostrar pontos por distância/área (Poisson disk ou grade adaptativa) → projetar caminhos até mesa/apoio permitido → evitar volume do objeto → dimensionar estabilidade → unir ramos se vantajoso → gerar interface → simular deposição do próprio suporte → reavaliar sustentação da peça. Penalizar volume, marcas de contato e dificuldade de remoção. Suporte fino também pode falhar por vibração, calor ou colisão; alertar e oferecer reforço.

### Editor de suportes

Selecionar coluna individual por raycast ou árvore de entidades; arrastar base e ponta, mudar diâmetro e altura, duplicar, excluir, dividir, bloquear, mesclar, adicionar escoras, pintar contatos e visualizar zonas de alcance. IDs estáveis; seleção por componente; permitir congelar suportes manuais antes de regenerar automáticos. Mostrar prévia e impacto na sustentação ao editar. Exportar suportes como geometria opcional, além do G-code integrado.

### Cortador de precisão (objetos e suportes)

Ferramenta de plano de corte com posição XYZ, ângulo, gizmo, entrada numérica, snap para camadas e unidades em mm. Modos: plano completo, caixa, cilindro e corte local por seleção. Opções manter lado superior/inferior/ambos, separar em objetos, fechar faces de corte, preservar transformações e gerar encaixes/pinos (fase posterior).

Requisito essencial: **cortar apenas uma coluna selecionada**, sem afetar outras colunas, a peça ou ramos adjacentes. A operação deve trabalhar no ID da entidade ou subramo selecionado; o plano pode atravessar todo o modelo visualmente, mas sua máscara de aplicação fica limitada à seleção. Permitir encurtar coluna, remover trecho, dividir em segmentos, ajustar ponto de corte por altura absoluta ou relativa, manter ambas as partes e desfazer. Para suportes procedurais, alterar parâmetros/topologia antes de tesselação; para malhas, usar clipping robusto e fechar somente quando necessário. Se o corte interromper a ligação da ponta à base, sinalizar suporte flutuante e oferecer reconexão/escora; não exportar suporte inválido silenciosamente. Recalcular somente regiões afetadas e suas dependências.

### Critérios de aceitação dos suportes

- Criar, selecionar, editar e cortar uma coluna sem modificar a malha nem outras entidades.
- Gerar suportes finos imprimíveis com base, contato e caminho contínuo; detectar colunas flutuantes.
- Comparar volume, tempo e área de contato entre normal, árvore e microcolunas.
- Respeitar folgas, colisões e capacidade calibrada; regeneração preserva edições bloqueadas.

## 9. Impressão não planar — suporte arquitetural desde o início

A máquina inicial é cartesiana de três eixos com orientação fixa do bico. Não planar significa variar Z continuamente junto com X/Y, não inclinar fisicamente o bico. O objetivo inicial é acabamento de superfícies curvas e transições suaves; overhang não planar avançado é experimental, não uma solução universal contra gravidade.

### Modos

1. Planar convencional e altura variável global por camada.
2. Hybrid non-planar skin: base planar e uma ou mais camadas superficiais conformais sobre regiões suaves, respeitando espessura e continuidade.
3. Z variável localizado: subdivisão e rampas em regiões selecionadas, preservando transições e ordem causal de deposição.
4. Trajetórias conformais e overhangs experimentais: otimizar superfície e ancoragem em 3D; somente liberar após testes físicos.

### Algoritmo inicial

- Extrair regiões de superfície acessíveis de cima; construir height field z=f(x,y) via raycast/interpolação e detectar superfícies multivaloradas, descontinuidades e cavidades.
- Selecionar regiões com inclinação/curvatura compatível com o envelope físico do cabeçote e a capacidade de Z. Excluir áreas ocultas ou com risco de colisão.
- Definir superfícies intermediárias monotônicas com espessuras locais viáveis, conectadas à base planar; evitar vazios e sobreposição entre regiões. Calcular distância normal à superfície e largura efetiva para volume.
- Gerar contornos e hatch em XY, projetar pontos em Z; discretizar por erro de corda, inclinação, curvatura e resolução do firmware. Preservar continuidade e limitar variações abruptas de velocidade/altura.
- Calcular comprimento espacial `L=sqrt(dx²+dy²+dz²)`, volume por seção local e velocidade limitada por vazão e componentes XYZ. Considerar restrições de Z e aceleração. Ajustar travel, retração, clearance e ordem.
- Simular material depositado, verificar envelope do bico/bloco/ventoinhas/dutos/carenagem e dependências. Se não houver caminho seguro, retornar à região planar e explicar o motivo.

### Colisão e máquina real

Modelar cabeçote com geometria simplificada conservadora: cone do bico, bloco V6, dissipador, sensor, dutos originais e extensões de encaixe. Manter margem de segurança configurável, verificar volume varrido ao longo de extrusões e travels contra material já depositado, suportes, mesa, grampos e limites. Compensação de malha Klipper pode alterar Z real: considerar a malha ativa e offsets na estimativa ou aumentar margem/impedir exportação não planar quando desconhecidos. Checar inclinação máxima conforme geometria e altura de camada, não assumir ângulo universal. Não usar Z-hop como substituto de validação.

### Preview e aceitação não planar

Visualizar superfície alvo, trajetórias XYZ, rampas, mapa de inclinação e clearance, colisões e regiões revertidas. Exportar G1 XYZ E F coordenados, sem comandos personalizados obrigatórios. Testes: rampa suave, cúpula baixa, superfície ondulada, transição plana/curva, obstáculo e cavidade com fallback. Primeiro validar em simulador e em movimentos sem extrusão supervisionados quando seguros, depois corpos de prova físicos. Não habilitar por padrão em impressões comuns enquanto não calibrado.

## 10. Modelo físico e otimização dinâmica

### Vazão e extrusão

Para linha prensada com w >= h: área aproximada `A=h*(w-h)+pi*h²/4`. Volume `V=A*L`; extrusão `E=V/(pi*d²/4)` com diâmetro do filamento d. Vazão `Q=V/t`; limitar velocidade por `v<=Qmax/A`, usando volume real do segmento. Para não planar, usar comprimento espacial e seção local; para bridges, seção própria calibrada. Largura variável deve preservar cobertura e volume; considerar multiplicador de fluxo, limites de extrusora, retrações e pressure advance.

### Temperatura preditiva

Modelo térmico calibrado por material/hotend (constante de tempo distinta aquecimento/resfriamento; dependência de ventoinha e vazão). Estimar cronograma com lookahead; antecipar M104 para regiões suficientemente longas; evitar M109 no meio da impressão salvo necessidade explícita; respeitar faixa do fabricante, temperatura mínima de extrusão e limites do firmware; não reduzir temperatura se causar subextrusão/baixa adesão. Limitar frequência e amplitude de mudanças, incluir retorno à temperatura nominal. Mostrar alvo versus estimativa versus medição. PETG da Vyper: 215 °C foi usado no Benchy, mas não é temperatura universal nem validação de adesão; não reduzir automaticamente.

### Resfriamento

Planejar M106/M107 com antecipação baseada na resposta da ventoinha, tempo mínimo de camada, direção da trajetória e material. Perfil polar de eficiência medido por bridges em várias orientações; sugerir rotação da peça. Vyper atual usa controle conjunto dos dutos laterais; não assumir controle independente. Considerar extensões de encaixe para direcionar ar abaixo do bico sem atingir bloco aquecedor; repetir calibração após alterar dutos. Evitar resfriar excessivamente ABS/ASA ou comprometer adesão.

### Movimento

Limites separados por eixo e direção: para vetor unitário u, `a_lim=min(a_x/abs(u_x), a_y/abs(u_y), a_z/abs(u_z))` ignorando componentes nulas; aplicar também limites globais, velocidade, torque e ressonância. Planejar junções e velocidades efetivas com modelo aproximado do lookahead Klipper. Input Shaper reduz vibração, não garante ausência de perda de passos. Pressure Advance calibrado por material; alteração dinâmica futura só com testes e sincronização correta, sem confundir compensação de pressão com multiplicador de fluxo.

### Otimizador

Gerar candidatos (ordem, largura, direção, velocidade, fluxo, temperatura, suporte, orientação) e minimizar custo normalizado `C=α*tempo+β*risco+γ*erro_dimensional+δ*material+ε*penalidade_estrutural`. Restrições físicas e de segurança são rígidas, não trocadas por ganho de tempo. Presets qualidade/equilíbrio/velocidade e controles independentes para resistência, tolerância, suporte e tempo. Começar por heurísticas determinísticas e regressão; ML opcional após dados suficientes. Registrar motivos e versão do modelo para reprodução.

## 11. G-code, Klipper e segurança

Exportador determinístico com G90 (XYZ absoluto), M83 (E relativo) como padrão próprio; declarar unidades mm, estados e parâmetros. Suportar parsing de G90/G91, M82/M83, G92, G0/G1, retrações, feedrate modal e macros conhecidas ao importar G-code externo. Comandos desconhecidos que alterem estado, arcos não suportados, offsets ou troca de ferramenta devem impedir otimização não confiável. Preservar start/end configuráveis e não duplicar homing/aquecimento de macros. Nunca editar `printer.cfg` automaticamente.

Comandos nativos: M104/M109, M140/M190, M106/M107, M204 S, G1, SET_VELOCITY_LIMIT, SET_PRESSURE_ADVANCE, BED_MESH_PROFILE LOAD=default (quando existe e foi validado). Normalizar M204 P isolado/T isolado quando importado, sem exceder limites calibrados. Não desativar proteções térmicas, endstops ou limites. Usar G-code compatível com o firmware e validar estado de aquecimento antes da extrusão.

Validador: coordenadas e envelopes, limites XYZ/E, velocidade, aceleração, vazão, temperatura, volumes, retrações balanceadas, estado modal, ordem de deposição, colisões, movimentos não planares, suportes conectados, macros e dependências. Exportação bloqueada em erros críticos; alertas explicados. Não iniciar impressão remotamente sem confirmação do operador. G-code inicial deve respeitar homing, offsets e malha real; não derivar Z zero a partir de uma malha problemática.

Moonraker: conectar, consultar objetos e configuração relevante, status, malha, temperatura, progress, upload, start/pause/resume/cancel, telemetria e logs. Autenticação, credenciais locais protegidas, timeouts e reconexão; não expor API na internet sem proteção. Futuro módulo Python Klipper para `ADAPTIVE_REGION` e políticas de controle; comandos não existem nativamente e só serão usados quando instalados. Respeitar fila de movimentos, atuar apenas em movimentos futuros e manter mecanismos de segurança. Câmera/encoder/ADXL/IR e feedback em circuito fechado são experimentais.

## 12. Perfis e calibração

Separar impressora, cinemática, hotend, bico, filamento, ventilação, qualidade e suporte. Herança e overrides por objeto/região. Importar perfis sem confiar em limites não verificados.

```json
{
  "printer": "Anycubic Vyper", "firmware": "klipper",
  "kinematics": "cartesian", "build_volume_mm": [245,245,260],
  "hotend": "V6", "nozzle_mm": 0.6, "filament_mm": 1.75,
  "extruder": "bowden", "probe": "strain_gauge",
  "provisional_limits": {"velocity_mm_s": 150, "acceleration_mm_s2": 1200, "flow_mm3_s": 10, "z_velocity_mm_s": 10},
  "cooling": {"type": "dual_side", "independent": false},
  "adaptive": {"flow_limit": true, "overhang": true, "bridge": true, "thermal": false, "xy_compensation": false, "nonplanar": false}
}
```

Os valores são provisórios, não garantias. Confirmar bico real (o cfg apresentado anteriormente ainda indicava 0,4 mm), termistor V6, PID, endstop/Z-offset e bed mesh. A malha anterior tinha variação próxima de 0,97 mm e referência negativa; resolver a referência e estabilidade mecânica antes de ensaios não planares. Calibrar extrusão, primeira camada, temperatura, fluxo máximo, PA, Input Shaper, aceleração, resposta térmica, resfriamento em quatro/oito direções, bridges de diferentes vãos, overhangs, microcolunas (altura/diâmetro/contato), folgas de suporte e envelope do cabeçote. Armazenar resultados com versão de hardware/material, condições e confiança. Assistente gera corpos de prova e permite registrar avaliações manuais, fotos e medições.

## 13. Estrutura do repositório

```text
adaptive-slicer/
  frontend/src/{viewport,editor,supports,cutter,preview,calibration,printer,settings}/
  desktop/electron/
  backend/{api,models,services,storage,jobs}/
  engine/
    ir/{types,serialization,dependency_graph}.py
    mesh/{importer,repair,slicing}.py
    geometry/{polygons,offsets,spatial_index,occupancy,collision}.py
    toolpaths/{walls,infill,skin,bridges,travel,adhesion}.py
    supports/{generator,columns,tree,normal,hybrid,interface,editor,validation}.py
    cutter/{selection,plane,volume,procedural,mesh_clip}.py
    nonplanar/{heightfield,surface_planner,projection,transition,clearance}.py
    adaptive/{support_map,anchoring,overhang,flow,thermal,cooling,motion,optimizer}.py
    gcode/{parser,state_machine,generator,validator,klipper}.py
    simulation/{kinematics,thermal,extrusion,time_estimator}.py
  integrations/moonraker/
  profiles/{printers,materials,hotends,supports}/
  calibration/
  tests/{unit,geometry,golden,integration,hardware}/
  docs/
  pyproject.toml
  README.md
```

## 14. API e dados

`POST /projects`, `POST /models/import`, `PATCH /objects/{id}`, `POST /slice`, `POST /supports/generate`, `PATCH /supports/{id}`, `POST /cut/preview`, `POST /cut/apply`, `POST /optimize`, `POST /validate`, `GET /preview/{job}`, `GET /compare/{job}`, `GET /jobs/{id}`, `POST /jobs/{id}/cancel`, `GET /profiles`, `POST /calibration/generate`, `POST /printer/connect`, `POST /printer/upload`, `POST /printer/start`, `WS /ws/jobs`, `WS /ws/printer`. Contratos tipados, IDs estáveis, erros estruturados, validação de caminhos e arquivos, limites de tamanho e proteção contra arquivos malformados. Jobs cacheados por hash de geometria, perfil e versão do motor; edição invalida dependências afetadas.

SQLite: projects, objects, modifiers, support_entities, cuts, profiles, calibration_runs, slice_jobs, optimization_runs, print_runs, telemetry_index. Arquivos binários fora do banco com manifesto e checksum. Não armazenar credenciais em logs.

## 15. Roadmap e gates de entrega

- [ ] F0: repositório, CI, IR XYZ genérica, perfis, editor e importação de malhas, testes de geometria.
- [ ] F1: fatiamento planar próprio, paredes, infill linhas, skin, travel, primeira camada, G-code Klipper, validador; imprimir cubo e peça com furo. Não usar CuraEngine como fallback de produção.
- [ ] F2: preview real do IR/G-code, comparação baseline, mapa de sustentação, vazão e velocidade adaptativas, relatório; reutilizar conceitos do pós-processador Python anterior após auditoria (não presumir que código existente é completo).
- [ ] F3: suporte normal e microcolunas, editor por entidade, corte local por coluna, suporte manual e bloqueadores, detecção de suporte flutuante. Validar torre de colunas e remoção.
- [ ] F4: bridges e overhangs com ancoragem, direção, ordem, resfriamento, largura variável e compensação XY experimental; árvore/híbrido e interface. Validar torres e Benchy.
- [ ] F5: **não planar funcional inicial**: skin conformal, height field, rampas, colisão 3D, fallback planar, preview e G-code XYZ. Validação de cúpula/rampa e obstáculo; feature flag experimental.
- [ ] F6: Moonraker, telemetria, calibração, modelo térmico, ventilação direcional e cinemática; PA adaptativo apenas após validação.
- [ ] F7: não planar avançado, altura localizada, suportes orgânicos avançados, infill adaptativo, otimização de orientação, paredes finas e gap fill robustos.
- [ ] F8: sensores, visão computacional e controle em circuito fechado; perfis CoreXY, MMU, múltiplas extrusoras e mistura CMYKW com antecipação de purga/transição.

O MVP expandido inclui motor próprio, suportes finos editáveis, corte seletivo e não planar inicial (F0–F5); F1 é uma entrega técnica intermediária. Recursos experimentais permanecem desligados por padrão, embora a arquitetura e o preview os suportem desde F0. Não confundir implementação planejada com funcionalidade existente.

## 16. Testes e critérios de sucesso

Geometria: cubo, cilindro, furo, ilhas, paredes finas, malha aberta, faces coplanares, modelo rotacionado, superfícies curvas. Comparar área/volume com soluções analíticas. G-code: extrusão relativa/absoluta, retração, G92, estados modais, limites, start/end, M204, macros, caminhos XYZ; testes round-trip e invariantes de volume. Suportes: coluna isolada, corte parcial, ramos, suporte flutuante, obstáculos, distância de contato. Não planar: superfície conhecida, inclinação crítica, colisão de bloco/duto, Z limite, transição e fallback. Desempenho: medir tempo e memória em modelos pequenos e complexos; comparar antes/depois de otimização.

Validação física A/B: mesmo material seco, máquina, bico, orientação e condições; baseline convencional próprio e Cura externo como referência opcional de benchmark, nunca dependência. Medir queda de bridge em mm, ângulo de overhang aceitável, erro dimensional, massa, tempo real, volume/tempo de suporte, marcas de remoção, resistência relativa, estabilidade térmica e falhas. Repetir ensaios e registrar variabilidade. Não declarar melhora percentual sem dados. Gates: nenhum movimento inválido/colisão conhecida, nenhum limite violado, suporte contínuo e resultados físicos aceitáveis antes de habilitar por padrão.

## 17. Decisões e riscos

Motor independente foi escolhido para controlar geração de trajetória antes da exportação. Usar bibliotecas geométricas não equivale a depender de outro slicer. Complexidade de contornos robustos, paredes finas, suportes e colisão não planar é significativa. Não planar de três eixos tem acesso limitado; modelo térmico não mede diretamente a temperatura do polímero; microcolunas podem perder estabilidade; estimativas de Klipper não reproduzem perfeitamente firmware. Priorizar fallback, validação e telemetria. O código do antigo sistema web de suporte não foi fornecido nesta solicitação; sua integração depende de acesso e auditoria. Não há medidas do cabeçote/dutos adaptados, portanto nenhum envelope físico foi certificado. Este documento é uma especificação, não um slicer implementado nem validado fisicamente.
