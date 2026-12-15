# Ambiente de testes na VPS

## Onde retomar

Em 08/12/2026, a VPS estava executando a versão `d261626` da branch `master`. A interface e a API estão acessíveis via HTTPS. [Atendimento online](https://atendimento.irtechoficial.com.br/) [Verificação da API](https://atendimento.irtechoficial.com.br/api/health)

- Use o espaço **`irtech`** com a conta de administrador da empresa para acessar **Canais** e **Conversas**. O espaço **`ir-tech`** é o da administração da plataforma. As credenciais devem ser solicitadas à IRTECH e mantidas fora do Git.
- Em **Canais**, a conexão **WhatsApp teste Meta** vincula o número de demonstração do app **IRTECH Atendimento** ao setor **Atendimento**. A assinatura do campo `messages` e o vínculo do app com a conta de teste foram confirmados.
- Foi validado o fluxo em que o celular responde ao número de teste, a mensagem aparece em **Conversas**, e a resposta enviada pelo painel chega ao WhatsApp. Em uma nova conversa, o menu de quatro opções chegou ao celular e o painel registrou **Opção escolhida · 2 - Infraestrutura e TI** no histórico. As quatro opções continuam no setor **Atendimento**.
- A configuração do app na Meta foi salva com ícone, categoria e URL da Política de Privacidade. Na última consulta ao painel, a verificação da empresa constava como **Aprovado** e o envio para análise do app, como **Em análise**.

### Teste da A2 Manipulação (14/12/2026)

O espaço **`a2-manipulacao`** tem os setores **Orçamentos**, **Acompanhamento de pedidos** e **Atendimento** e um menu de três opções que encaminha para eles. Em 14/12/2026, a conexão **WhatsApp teste Meta** foi movida do espaço `irtech` para a A2, com o setor padrão **Atendimento**, para validar o menu com o número de demonstração. Enquanto durar o teste, o espaço `irtech` fica sem canal. O backup do banco anterior à mudança está em `/opt/atendimento-staging/backups/`. O período de teste da A2 não foi iniciado.

Para devolver o número à IRTECH, remova a conexão em **a2-manipulacao → Canais** e conecte-a novamente em **irtech → Canais**, com o setor **Atendimento**.

### Próximos passos

1. Consulte **Análise do app** na Meta e confira quais evidências ainda precisam ser enviadas. O teste com o celular validou o envio de mensagens pelo Atendimento e pode ser repetido para gravar a demonstração de envio. O painel também orienta a gravar separadamente a criação de um modelo de mensagem.
2. Para conectar o número comercial e manter o WhatsApp Business no celular, complete o fluxo oficial de **Coexistência**. O painel do Atendimento ainda não implementa o cadastro incorporado. Todo o fluxo validado até aqui usou o número de demonstração da Meta. [Onboarding de usuários do WhatsApp Business](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users/)
3. Antes de receber conversas reais do piloto, defina e valide o procedimento de exclusão de contatos e conversas após os 10 dias descritos na política.

### Histórico de commits

| Commit | Entrega |
| --- | --- |
| [`9e2b1e7`](https://github.com/IRTech-RJ/Atendimento/commit/9e2b1e7) | Canais, período de teste e melhorias no painel de atendimento. |
| [`2c99180`](https://github.com/IRTech-RJ/Atendimento/commit/2c99180) | Documentação inicial do ambiente de testes na VPS. |
| [`e5f82be`](https://github.com/IRTech-RJ/Atendimento/commit/e5f82be) | Verificação do webhook antes de conectar um canal de WhatsApp. |
| [`25c0acc`](https://github.com/IRTech-RJ/Atendimento/commit/25c0acc) | Política de Privacidade pública do piloto, com acesso pela tela de login. |
| [`b38d63c`](https://github.com/IRTech-RJ/Atendimento/commit/b38d63c) | Menu interativo da IRTECH e registro da opção escolhida no histórico. |
| [`592da27`](https://github.com/IRTech-RJ/Atendimento/commit/592da27) | Menu de WhatsApp configurável e encaminhamento por setor. |
| [`f715654`](https://github.com/IRTech-RJ/Atendimento/commit/f715654) | Senhas de 8 caracteres para usuários da empresa. |
| [`68c8563`](https://github.com/IRTech-RJ/Atendimento/commit/68c8563) | Botão Sair sempre visível, com rolagem no menu lateral. |
| [`d261626`](https://github.com/IRTech-RJ/Atendimento/commit/d261626) | Opção do menu que encaminha o cliente para outro número de WhatsApp. |
| [`72ab133`](https://github.com/IRTech-RJ/Atendimento/commit/72ab133) | Acompanhamento de requisições pelo WhatsApp e conector do FórmulaCerta. |

## Teste com o número de demonstração da Meta

1. No espaço `ir-tech`, crie ou selecione uma empresa de teste. Cadastre um setor de atendimento e um administrador da empresa. Abra o espaço da empresa usando o identificador dela no login.
2. Em um app de teste da Meta, selecione o número de teste, adicione um celular autorizado como destinatário e gere um token de acesso. Na empresa, abra **Canais → Conectar Meta Cloud API**. Preencha o **Phone Number ID**, o token de acesso, o setor padrão e um token de verificação escolhido para o webhook. [Guia de teste da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started/)
3. Na VPS, adicione o App Secret da Meta como `WHATSAPP_APP_SECRET` no arquivo protegido `/opt/atendimento-staging/.dev.vars`. Mantenha o valor de `DATA_ENCRYPTION_KEY` para preservar o acesso aos tokens já salvos. A partir de `/opt/atendimento-staging`, execute `docker compose restart app` para recarregar os valores.
4. No painel da Meta, configure a URL abaixo e use o mesmo token de verificação informado em **Canais**. Assine o campo `messages` no app e vincule o app à conta de teste da Meta com `POST /{WABA-ID}/subscribed_apps` usando o token do app de teste. Envie a primeira mensagem pelo painel da Meta e responda pelo celular. Confirme a chegada em **Conversas** e responda por lá para conferir a entrega no celular. [Rota do webhook](https://atendimento.irtechoficial.com.br/api/webhooks/whatsapp) [Como vincular o app à conta](https://www.postman.com/meta/whatsapp-business-platform/request/c1ai24q/subscribe-to-your-waba)

Para verificar a URL na Meta antes de ativar um canal, adicione `WHATSAPP_WEBHOOK_VERIFY_TOKEN` ao `.dev.vars` da VPS e reinicie o contêiner. Use esse token no campo de verificação da Meta. A validação da URL funciona assim que o token é configurado. Para receber mensagens, o Worker também precisa do `WHATSAPP_APP_SECRET` e de um canal configurado para o número.

### Renovar o token de acesso da Meta

O token temporário da tela **Etapa 1. Experimente** da Meta precisa ser renovado quando expira. No espaço `irtech`, abra **Canais → Meta Cloud API → Editar conexão → Continuar**, cole o token em **Novo token de acesso da Meta** e percorra **Continuar → Salvar alterações**. O painel guarda o novo token criptografado. Deixar o campo vazio preserva a credencial salva.

## Menu de boas-vindas da IRTECH

1. Entre como administrador da empresa. Em **Setores**, crie os grupos de atendimento, por exemplo **Digitalprice**, **Infraestrutura e TI** e **CFTV**.
2. Em **Equipe**, selecione os setores no cadastro ou use **Editar setores** em um atendente ou supervisor existente. Esses perfis só podem abrir conversas dos setores permitidos. Administradores da empresa têm acesso a todos os setores da empresa.
3. Em **Canais → Menu de atendimento**, escreva a saudação, adicione até 10 opções e escolha o setor de destino de cada uma. Salve com **Enviar menu nas novas conversas** marcado. Para desativar o envio, desmarque e salve.

Em **Encaminhar para**, uma opção também pode apontar para **Outro número de WhatsApp**. Informe o número com DDD (sem o 55, ele é adicionado aos números brasileiros) e, se quiser, a mensagem que antecede o link. Quando o cliente escolhe essa opção, o Atendimento responde com a mensagem e o link `wa.me` do número e marca a conversa como **Resolvida**. Se o envio falhar, a conversa continua aberta no setor padrão para a equipe responder.

Ao chegar, a conversa fica no setor padrão do canal. A primeira escolha válida no menu enviado encaminha a conversa e seu histórico inteiro para o setor escolhido. Se a opção apontar para um setor que ficou indisponível, a conversa permanece no setor padrão. Um menu já entregue usa os destinos que estavam configurados no momento do envio.

Para voltar ao menu inicial, o cliente pode digitar **0** ou tocar em **0 - Voltar ao menu** quando essa opção aparecer na lista. O robô abre um novo atendimento no setor padrão. O histórico anterior fica no setor em que foi atendido. A lista mostra o botão de retorno quando há espaço para mais uma opção.

O piloto `irtech` com o número indicado por `WHATSAPP_IRTECH_MENU_PHONE_NUMBER_ID` mantém o menu inicial com todas as opções em **Atendimento** até que um administrador salve a configuração de destinos.

Para validar com o mesmo celular, marque a conversa de teste anterior como **Resolvida** em **Conversas** e envie um novo **Olá** para o número de teste. Abra **Ver opções** no WhatsApp, escolha um item e confira o registro no painel.

## Cadastro de clientes

Em **Clientes**, cadastre o nome e o WhatsApp ou edite um contato que já apareceu pelo número. Use o DDD para telefones brasileiros e inclua o DDI com `+` para números de outros países. O robô usa o primeiro nome cadastrado ao enviar o menu inicial. Quando o contato ainda aparece pelo número, o robô usa a saudação geral.

## Acompanhamento de requisições

Em **Canais → Menu de atendimento**, escolha **Acompanhar requisição** em **Encaminhar para** e selecione o setor que assume a conversa quando o cliente pede a equipe. Quando o cliente escolhe essa opção, o robô procura as requisições do WhatsApp dele. Se encontrar, oferece a mais recente. Caso contrário, pede o número e responde a situação e a previsão. Uma requisição só é informada quando o telefone do cadastro corresponde ao WhatsApp que está perguntando. Após duas tentativas sem encontrar a requisição, a conversa segue para a equipe.

As requisições chegam pelo conector instalado no servidor da farmácia, que lê o banco do FórmulaCerta. A chave do conector é gerada em **Canais → Conector de requisições**. A instalação está descrita no [guia do conector](../connector/LEIAME.md).

No espaço `a2-manipulacao`, a opção **2 - Acompanhar pedido** usa o robô e encaminha para **Acompanhamento de pedidos**. Em 14/12/2026, as requisições de teste 10234 (em produção) e 10198 (entregue) foram associadas ao celular de teste, e a 10250, a outro telefone. Em 15/12/2026, a primeira sincronização real foi feita a partir do PC da IRTECH, pela Tailscale. O PC alcança o servidor da A2 em `192.168.0.2:3050`, onde o FórmulaCerta usa Firebird 2.5.4 com o banco `C:\FCERTA\DB\ALTERDB.IB`. Foram recebidas 2.310 requisições com telefone, dos últimos 60 dias. A chave ativa termina em `dJdc` e está no `connector/config.json` desse PC, fora do Git. Para a operação contínua, instale o conector em um computador da A2 que fique sempre ligado, como o próprio servidor, e agende a execução a cada 5 minutos.

## Política de Privacidade do piloto IRTECH

Use a página pública do Atendimento no campo **URL da Política de Privacidade** do app na Meta. A página também fica acessível pela tela de login. [Política de Privacidade](https://atendimento.irtechoficial.com.br/privacidade/)

O prazo definido para os contatos e conversas do piloto é de 10 dias após a última interação de atendimento. O aplicativo ainda não automatiza a exclusão ao fim do prazo. Antes de receber conversas reais no piloto, defina quem fará a exclusão e valide o procedimento no banco de teste.

## Como a VPS está organizada

A VPS usa Docker para executar o build da interface e o Worker em modo local. O D1 de teste persiste em `/data`, montado no volume `atendimento-staging_data`. A aplicação escuta na porta `8787` do contêiner e em `127.0.0.1:18787` na VPS. O Caddy existente termina HTTPS e encaminha o tráfego pela rede `atendimento_staging_edge`.

O checkout do Git fica em `/opt/atendimento-staging/source`. Os arquivos de operação ficam em `/opt/atendimento-staging`. O Caddy lê `/opt/dp-license-https/Caddyfile`, que contém o bloco do Atendimento. [Arquivos da VPS](../deploy/vps/), [Bloco do Caddy](../deploy/vps/Caddyfile.atendimento)

## Atualizar e verificar

Com acesso SSH à VPS, faça o backup do banco de teste antes de publicar uma versão com migrações. Depois, execute os comandos abaixo.

```sh
cd /opt/atendimento-staging
git -C source pull --ff-only origin master
cp source/deploy/vps/Dockerfile source/deploy/vps/.dockerignore source/deploy/vps/compose.yml .
export ATENDIMENTO_IMAGE_TAG="$(git -C source rev-parse --short HEAD)"
docker compose config --quiet
docker compose up -d --build
docker compose ps
curl -fsS https://atendimento.irtechoficial.com.br/api/health
```

O build usa o `package-lock.json` e o contêiner aplica as migrações pendentes no volume existente ao iniciar. Mantenha o `.dev.vars` no diretório de operação da VPS, com permissões `0440` e grupo `1000`, para leitura pelo usuário Node do contêiner. Guarde os segredos fora do repositório e preserve o volume ao recriar o contêiner.

Se o proxy `dp_license_https` for recriado, confira se ele continua conectado à rede `atendimento_staging_edge`. Para reconectá-lo, execute `docker network connect atendimento_staging_edge dp_license_https`. Valide o Caddy antes de recarregar alterações de configuração.

```sh
docker exec dp_license_https caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker exec dp_license_https caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
```
