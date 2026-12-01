# Ambiente de testes na VPS

## Onde retomar

- Em 25/11/2026, a versão `9e2b1e7` foi publicada. A interface, os arquivos estáticos, a API e o certificado HTTPS foram verificados. O administrador inicial já foi cadastrado. Entre no espaço `ir-tech` com uma conta administrativa. [Atendimento online](https://atendimento.irtechoficial.com.br/)
- As sete migrações, a compilação e o teste de integração da API passaram. Em um banco local separado, um evento simulado do WhatsApp criou o contato e a conversa no setor configurado. Repetir o evento manteve uma só mensagem.
- Em 01/12/2026, uma resposta enviada pelo celular ao número de demonstração da Meta chegou a **Conversas**, no setor **Atendimento** do espaço `irtech`. A integração com o número comercial da IRTECH ainda está pendente.

## Teste com o número de demonstração da Meta

1. No espaço `ir-tech`, crie ou selecione uma empresa de teste. Cadastre um setor de atendimento e um administrador da empresa. Abra o espaço da empresa usando o identificador dela no login.
2. Em um app de teste da Meta, selecione o número de teste, adicione um celular autorizado como destinatário e gere um token de acesso. Na empresa, abra **Canais → Conectar Meta Cloud API**. Preencha o **Phone Number ID**, o token de acesso, o setor padrão e um token de verificação escolhido para o webhook. [Guia de teste da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started/)
3. Na VPS, adicione o App Secret da Meta como `WHATSAPP_APP_SECRET` no arquivo protegido `/opt/atendimento-staging/.dev.vars`. Mantenha o valor de `DATA_ENCRYPTION_KEY` para preservar o acesso aos tokens já salvos. A partir de `/opt/atendimento-staging`, execute `docker compose restart app` para recarregar os valores.
4. No painel da Meta, configure a URL abaixo e use o mesmo token de verificação informado em **Canais**. Assine o campo `messages` no app e vincule o app à conta de teste da Meta com `POST /{WABA-ID}/subscribed_apps` usando o token do app de teste. Envie a primeira mensagem pelo painel da Meta e responda pelo celular. Confirme a chegada em **Conversas** e responda por lá para conferir a entrega no celular. [Rota do webhook](https://atendimento.irtechoficial.com.br/api/webhooks/whatsapp) [Como vincular o app à conta](https://www.postman.com/meta/whatsapp-business-platform/request/c1ai24q/subscribe-to-your-waba)

Para verificar a URL na Meta antes de ativar um canal, adicione `WHATSAPP_WEBHOOK_VERIFY_TOKEN` ao `.dev.vars` da VPS e reinicie o contêiner. Use esse token no campo de verificação da Meta. A validação da URL funciona assim que o token é configurado. Para receber mensagens, o Worker também precisa do `WHATSAPP_APP_SECRET` e de um canal configurado para o número.

## Menu de boas-vindas da IRTECH

Defina `WHATSAPP_IRTECH_MENU_PHONE_NUMBER_ID` no arquivo protegido `.dev.vars` da VPS com o identificador do número de teste e reinicie o app. O menu é enviado após a primeira mensagem de uma nova conversa do espaço `irtech`, no número indicado. A escolha entre **Digitalprice**, **Infraestrutura e TI**, **CFTV** e **Falar com atendente** aparece no histórico da conversa no setor padrão do canal.

Para validar com o mesmo celular, marque a conversa de teste anterior como **Resolvida** em **Conversas** e envie um novo **Olá** para o número de teste. Abra **Ver opções** no WhatsApp, escolha um item e confira o registro no painel.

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
