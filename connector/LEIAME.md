# Conector de requisições (FórmulaCerta)

O conector roda no servidor da farmácia. Ele lê as requisições no banco do FórmulaCerta e envia ao IRTECH Atendimento o número, a data, a situação, a previsão e o telefone do cliente. O robô do WhatsApp usa esses dados na opção **Acompanhar requisição** do menu. O conector envia somente a situação, sem fórmulas, medicamentos ou valores.

## Instalação

1. Instale o Node.js 20 ou superior no servidor da farmácia. Copie esta pasta para `C:\IRTECH\conector` e, dentro dela, execute `npm install --omit=dev`.
2. No Atendimento, entre como administrador da empresa. Em **Canais → Conector de requisições**, clique em **Gerar chave do conector** e copie a chave.
3. Copie `config.exemplo.json` para `config.json`. Preencha a chave, o arquivo do banco (`.FDB`), o usuário e a senha do Firebird. Se o banco for SQL Server, use `"tipo": "sqlserver"` com `host`, `instancia`, `nomeBanco`, `usuario` e `senha`.
4. Execute `node conector.mjs descobrir` para listar as tabelas com colunas de telefone, requisição e situação. Para ver todas as colunas de uma tabela, execute `node conector.mjs descobrir NOME_DA_TABELA`.
5. Ajuste `consulta` no `config.json` com as tabelas encontradas. A consulta deve devolver as colunas `NUMERO`, `DATA`, `SITUACAO` e `CLIENTE`, além de `WHATSAPP` ou `TELEFONE`. As colunas `PREVISAO`, `DETALHE` e `ATUALIZADO` são opcionais. Use `:desde` para limitar o período aos últimos `diasHistorico` dias.
6. Execute `node conector.mjs testar`. O comando mostra as primeiras requisições e cada valor de situação encontrado no banco. Associe esses valores em `situacoes` a um destes códigos: `recebida`, `orcamento`, `aguardando_pagamento`, `em_producao`, `pronta`, `saiu_entrega`, `entregue` ou `cancelada`.
7. Execute `node conector.mjs sincronizar` e confira o contador em **Canais → Conector de requisições**.
8. Para agendar a sincronização a cada 5 minutos, execute `powershell -ExecutionPolicy Bypass -File .\instalar-tarefa.ps1` como administrador.

## Operação

- A cada execução, o conector envia apenas as requisições novas ou alteradas e guarda o controle em `estado.json`. Para reenviar tudo, execute `node conector.mjs sincronizar tudo`.
- O histórico fica em `conector.log`.
- Ao gerar uma nova chave no Atendimento, a anterior deixa de funcionar. Atualize o `config.json` em seguida.
- Use um usuário do banco com permissão somente de leitura quando possível.
