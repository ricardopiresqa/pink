# Card 1dfwh7kj793 (Pink 1.0.53): idioma pt | es | en da interface, dicionário do motor, /idioma e lateral.
# Cenários executados por tests/test_pink_idioma_1053.py (headless, ConPTY, casa falsa; nada real é lido ou gravado).

Funcionalidade: tela de confiar na pasta no idioma escolhido

  Cenário: pergunta e cinco opções em português, espanhol e inglês
    Dado PINK_LANG=pt, es ou en e uma pasta com .pink que ainda não é confiável
    Quando o Pink abre a tela de confiança num terminal (ConPTY, 110x40)
    Então a pergunta "Confiar na pasta do projeto?" e as cinco opções saem traduzidas em pt e em es
    E em en a tela tem as cinco opções em inglês, exatamente como o original

Funcionalidade: outras telas do motor

  Cenário: configurações e seletor de modelo nos três idiomas
    Dado uma sessão aberta com PINK_LANG=pt, es ou en
    Quando eu abro /settings e /model
    Então a descrição "Automatically compact context when it gets too large" sai em pt e es
    E o aviso "Only showing models from configured providers..." sai em pt e es

  Cenário: /resume aparece traduzido
    Dado uma sessão aberta com PINK_LANG=pt
    Quando eu abro /resume
    Então o título "Resume Session (Current Folder)" não aparece em inglês

Funcionalidade: guarda do dicionário

  Cenário: nada visível fica sem tradução
    Dado o pacote construído
    Quando rodo "tools/i18n_motor.py faltando"
    Então a saída é vazia
    E o texto de /resume aparece na inventário de textos do motor

  Cenário: toda entrada tem pt e es com os mesmos {n} do original
    Dado o dicionário extensions/pink-i18n-motor.json
    Então toda entrada tem pt e es não vazios
    E cada tradução tem os mesmos {n} que o original

  Cenário: a build falha se a contagem de um texto mudar
    Dado um pacote com um texto ocorrendo 1 vez
    Quando a spec pede 2 ocorrências, ou uma tradução perde um {n}, ou falta es
    Então apply levanta MotorI18nError e nada é gravado

Funcionalidade: troca de idioma

  Cenário: /idioma es grava o arquivo e troca o texto
    Dado a escolha gravada pt em <pasta do Pink>/idioma
    Quando eu digito "/idioma es" e abro /settings
    Então o arquivo diz "es" e a descrição sai em espanhol

  Cenário: outra sessão troca em menos de um segundo
    Dado um processo com o idioma pt lido
    Quando outro processo grava es na mesma pasta
    Então o primeiro passa a dar es em menos de 1 s

  Cenário: PINK_LANG posto à mão continua en mesmo com PINK_LANG_AUTO=pt herdado
    Dado PINK_LANG=en, PINK_LANG_AUTO=pt e o arquivo idioma com es
    Quando o núcleo lê o idioma
    Então o idioma é en

  Cenário: plural do dicionário em pt
    Dado o texto "Restored {0} queued message{1} to editor" com valores 2 e "s"
    Quando tt traduz em pt
    Então sai "2 mensagens da fila de volta ao editor"

  Cenário: PINK_LANG posto à mão vence a escolha gravada
    Dado PINK_LANG=en e o arquivo idioma com pt
    Quando eu abro /settings e tento /idioma es
    Então a tela sai em inglês e o arquivo continua pt

Funcionalidade: lateral (mux)

  Cenário: clique em ES grava o arquivo e o título vira SESIONES
    Dado a lateral em inglês (SESSIONS)
    Quando eu clico no hit lang:es
    Então o arquivo diz es e o título da lateral vira SESIONES

Funcionalidade: round 4 (1.0.53)

  Cenário: /resume em pt com o título e o filtro traduzidos
    Dado PINK_LANG=pt e uma sessão aberta
    Quando eu abro /resume
    Então aparecem "Retomar sessão (pasta atual)" e "◉ Pasta atual"

  Cenário: guarda vê o título e o filtro do /resume
    Dado o pacote construído
    Então o inventário tem "Resume Session (Current Folder)", "◉ Current Folder" e "  No sessions in current folder..."

  Cenário: sessão do Claude aberta pelo /resume abre com histórico, sem home e sem "Nova sessão iniciada"
    Dado uma sessão sintética do Claude na pasta atual, PINK_LANG=pt
    Quando eu escolho a sessão no /resume
    Então o histórico aparece, o editor fica embaixo, e não há a caixa da home nem "✓ Nova sessão iniciada"

  Cenário: "+ nova sessão" lista só as sessões que não estão abertas
    Dado uma sessão aberta na lateral e outra salva de outra pasta
    Quando eu abro "+ nova sessão"
    Então só a salva aparece, e o clique na linha dela abre a salva

Funcionalidade: valores não traduzidos

  Cenário: a mesma decisão de confiança em pt e en
    Dado duas sessões, uma em pt e outra em en, aceitando a primeira opção
    Quando cada uma grava a decisão
    Então trust.json tem o mesmo valor nas duas
