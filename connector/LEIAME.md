# Conector de requisições (FórmulaCerta)

O conector roda no servidor da farmácia. Ele lê as requisições no banco do FórmulaCerta e envia ao IRTECH Atendimento o número, a data, a situação, a previsão e o telefone do cliente. O robô do WhatsApp usa esses dados na opção **Acompanhar requisição** do menu. O conector envia somente a situação, sem nome do cliente, fórmulas, medicamentos ou valores. Requisições sem telefone não são enviadas, porque o robô só informa a situação quando o telefone corresponde ao WhatsApp de quem pergunta.

## Instalação

1. Instale o Node.js 20 ou superior no servidor da farmácia. Copie esta pasta para `C:\IRTECH\conector` e, dentro dela, execute `npm install --omit=dev`. Se preferir não instalar o Node, coloque o `node.exe` (Windows Server 2016 ou superior) em `node\node.exe` dentro da pasta e use `.\node\node.exe` no lugar de `node` nos comandos abaixo. O `instalar-tarefa.ps1` usa esse `node.exe` automaticamente.
2. No Atendimento, entre como administrador da empresa. Em **Canais → Conector de requisições**, clique em **Gerar chave do conector** e copie a chave.
3. Copie `config.exemplo.json` para `config.json`. Preencha a chave, o arquivo do banco (no FórmulaCerta, `C:\FCERTA\DB\ALTERDB.IB`), o usuário e a senha do Firebird. Se o banco for SQL Server, use `"tipo": "sqlserver"` com `host`, `instancia`, `nomeBanco`, `usuario` e `senha`.
4. Execute `node conector.mjs descobrir` para listar as tabelas com colunas de telefone, requisição e situação. Para ver todas as colunas de uma tabela, execute `node conector.mjs descobrir NOME_DA_TABELA`.
5. Ajuste `consulta` no `config.json` com as tabelas encontradas. A consulta deve devolver as colunas `NUMERO`, `DATA` e `SITUACAO`, além de `WHATSAPP` ou `TELEFONE`. As colunas `PREVISAO`, `DETALHE`, `ATUALIZADO` e `CLIENTE` são opcionais. O robô não usa o nome do cliente. Use `:desde` para limitar o período aos últimos `diasHistorico` dias.
6. Execute `node conector.mjs testar`. O comando mostra as primeiras requisições e cada valor de situação encontrado no banco. Associe esses valores em `situacoes` a um destes códigos: `recebida`, `orcamento`, `aguardando_pagamento`, `em_producao`, `pronta`, `saiu_entrega`, `entregue` ou `cancelada`.
7. Execute `node conector.mjs sincronizar` e confira o contador em **Canais → Conector de requisições**.
8. Para agendar a sincronização a cada 5 minutos, execute `powershell -ExecutionPolicy Bypass -File .\instalar-tarefa.ps1` como administrador.

## Consulta do FórmulaCerta

O `config.exemplo.json` traz a consulta validada no FórmulaCerta da A2 Manipulação (Firebird 2.5.4, banco `C:\FCERTA\DB\ALTERDB.IB`). A consulta leva cerca de 2 segundos para 60 dias de histórico.

| Dado | Origem |
| --- | --- |
| Número, data de entrada e previsão de retirada | `FC12100` (`NRRQU`, `DTENTR`, `DTRET`), filial 1 |
| Situação | Etapa mais recente do PCP de cada série na `FC12500`, com a posição definida na `FC12540`. Quando há várias séries, vale a menos avançada. |
| WhatsApp | `NUMEROWHATSAPP` das mensagens do pedido (`FC0M200`), ligado por `FC12100.IDPEDIDOOMNICHANNEL` |
| Telefone do cadastro | `FC07200` (`NRDDD` + `NRTEL`), com preferência para celular |

As etapas do PCP da A2 têm estas posições: 1 Inclusão, 3 Correção, 4 Laboratório, 5 Liberação, 6 Gaveta e 7 Retirada. Elas correspondem a Recebida, Em produção, Em produção, Em produção, Pronta para retirada e Entregue, respectivamente. Em outra farmácia, as etapas podem ser diferentes: confira a `FC12540` e ajuste `situacoes`. Se a farmácia tiver mais de uma filial, ajuste `q.CDFIL = 1` na consulta.

Mantenha a consulta com filtro por `CDFIL` e `DTENTR`, que usam índice. Sem esse filtro, o Firebird 2.5 varre as tabelas inteiras e a consulta pode levar vários minutos no servidor da farmácia.

## Operação

- A cada execução, o conector envia apenas as requisições novas ou alteradas e guarda o controle em `estado.json`. Para reenviar tudo, execute `node conector.mjs sincronizar tudo`.
- O histórico fica em `conector.log`.
- Ao gerar uma nova chave no Atendimento, a anterior deixa de funcionar. Atualize o `config.json` em seguida.
- Use um usuário do banco com permissão somente de leitura quando possível.
