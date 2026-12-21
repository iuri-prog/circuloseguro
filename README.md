# Círculo Seguro

- Portal público: https://circuloseguro-apoio.netlify.app (atualiza sozinho a cada mudança na `main`)
- Área da equipe: https://circuloseguro-equipe.netlify.app (enviada à mão até ser ligada ao GitHub no Netlify, com a pasta `portal`)

Portal público (pedido de ajuda e relato) e área da equipe (voluntários, triagem e coordenação). **Não use dados reais** antes das revisões jurídica, psicológica e de segurança.

## Ver a demonstração

Precisa do Node.js 22 ou mais novo. Não usa internet nem Supabase; tudo é fictício e some ao recarregar.

```
npm install
npm start
```

Área da equipe: abra http://localhost:4173, escolha um perfil e use o código `000000`.

Portal público: rode `npm run publico` e abra http://localhost:4174. As duas demonstrações usam bancos separados: o que você envia em uma não aparece na outra.

## Pastas

| Pasta | O que é |
|---|---|
| `publico/` | O portal público. Preencha responsável, contato e prazo de guarda em `config.js` |
| `portal/` | A área da equipe. Hospede em outro endereço, separado do portal público |
| `supabase/` | Banco, permissões e configuração de acesso |
| `demo/` | Demonstração com dados fictícios. Nunca rode estes SQL no Supabase |
| `testes/` | `npm test` confere permissões e regras da fila no SQL real |

## Quem vê o quê

| | Coordenação | Triagem | Psicologia e jurídico | Divulgação |
|---|---|---|---|---|
| Relato e mensagens | Sim | Sim | Não | Não |
| Fila e casos | Sim | Sim | Só convites e casos próprios | Não |
| Contato da vítima | Sim, com motivo | Sim, com motivo | Só após aceite e concordância | Não |
| Escolher voluntário, aprovar equipe, impedimentos | Sim | Não | Não | Não |
| Pessoas apontadas, mapa e dossiês | Não | Não | Só jurídico autorizado | Não |
| Autorizar o jurídico, excluir dados | Sim | Não | Não | Não |
| Registro de acessos | Sim | Não | Não | Não |
| Estatísticas | Totais | Não | Não | Totais |

Quem está impedido em um caso deixa de vê-lo em todas as telas, inclusive no registro de acessos.

## Supabase

O banco e as regras de acesso já estão no projeto `ujzdqywgaiumvrggggfg`. Rode `npm run real` e abra http://localhost:4173 para usar o portal ligado a ele.

Para enviar mudanças futuras, sempre veja a prévia antes:

```
npx supabase login
npx supabase link --project-ref ujzdqywgaiumvrggggfg
npx supabase db push --dry-run --remote
npx supabase db push --remote
npx supabase config diff --remote
npx supabase config push --remote
```

O Supabase Advisor mostra um aviso "Can Execute SECURITY DEFINER Function" para cada função `cs_` e `pub_`. São esperados: elas são a única porta de entrada. As `cs_` conferem segundo fator, cadastro e perfil; as `pub_` só recebem dados ou exigem o código.

### Primeiras duas pessoas da coordenação

São necessárias duas, para que uma possa tratar um caso que cite a outra. Cada uma cria a conta em "Quero ser voluntário", confirma o e-mail e **para antes de preencher o cadastro**. Depois, no SQL Editor, rode uma vez para cada:

```sql
insert into privado.perfis (id, nome, papel, situacao)
select id, 'NOME DA PESSOA', 'coordenacao', 'ativo' from auth.users where email = 'EMAIL DA PESSOA';
```

### Celular perdido

Confirme a identidade da pessoa por outro meio. Depois, em Authentication > Users, remova o segundo fator dela. No próximo acesso, o portal pede um novo.

## Abrir o portal público

Ele nasce **fechado**: o próprio banco recusa pedidos e relatos. Entre na área da equipe como coordenação e abra **Situação do portal**. A tela mostra o que falta e abre o portal sozinha quando tudo estiver pronto:

1. duas pessoas na coordenação;
2. verificação automática funcionando (já vem ligada);
3. alerta no Telegram ligado e testado;
4. revisões jurídica, psicológica e de segurança registradas, só depois de feitas de verdade.

Desfazer uma revisão fecha o portal na hora. Ele também fecha sozinho se a verificação automática parar por 15 minutos. Quem já tem código continua lendo e escrevendo.

### Ligar o alerta no Telegram

1. No Telegram, abra uma conversa com **@BotFather**, envie `/newbot` e siga as perguntas. Escolha um nome neutro, como "Avisos da equipe".
2. Ele devolve um **token**. Não mande esse token a ninguém, nem por chat. Guarde-o no Supabase: menu *Integrations > Vault > Secrets > Add new secret*, com o nome `telegram_token`.
3. Crie um grupo no Telegram só com a coordenação e adicione o bot.
4. Em **Situação do portal**, toque em **Ligar o Telegram**, envie no grupo a mensagem que aparecer e toque em **Já enviei**.
5. Toque em **Enviar teste** e, quando chegar, em **O teste chegou**.

O aviso diz só "Há um alerta no portal da equipe". Repete a cada 15 minutos nas primeiras 2 horas e depois de hora em hora, até alguém assumir. Quem está impedido de ver o caso também recebe o aviso, mas não encontra nada na fila.

### Como o portal protege quem relata

- Relato anônimo não guarda nome nem contato. O portal não grava nada no aparelho.
- O código é guardado embaralhado (hash) e não pode ser recuperado. Com ele, a pessoa vê mensagens e autorizações, nunca o relato.
- O relato original não pode ser alterado. Correções entram como mensagem.
- Se o relato citar alguém da equipe, essa pessoa perde o acesso ao caso na hora. A comparação é por nome e pode errar para os dois lados: a triagem deve conferir, e a coordenação pode desfazer.
- Dados da pessoa apontada ficam separados. Só o jurídico autorizado vê, e só de vítimas que autorizaram o dossiê.

## Área jurídica

A coordenação autoriza cada advogada ou advogado em **Equipe > Autorizar dossiês**. Suspender a pessoa retira essa autorização.

- **Pessoas apontadas:** cada dado mostra o relato de origem e a situação (relatado, documentado, encaminhado ou descartado). O sistema sugere possíveis repetições, mas só uma pessoa junta.
- **Mapa de conexões:** liga relatos, pessoas, grupos, lugares e períodos. Vínculo com um grupo não indica participação em crime.
- **Dossiês:** preparar, revisar, aprovar e só então imprimir ou salvar em PDF. A identidade da vítima não entra. Se uma vítima retirar a autorização, o dossiê deixa de abrir.

O texto do relato vai para o dossiê sem alteração e pode conter nomes: quem aprova precisa ler inteiro.

## Excluir dados

Em **Fila**, no fim da página, a coordenação vê os casos encerrados que ainda guardam dados e pode excluí-los digitando o código. Não dá para desfazer. O prazo prometido ao público é de 90 dias após o encerramento: a tela marca os vencidos, mas quem exclui é uma pessoa. Cópias em backups do Supabase somem conforme o plano contratado.

Termos, mensagens prontas, roteiro de acolhimento e plano para vazamento: `docs/etapa-7-termos-mensagens-roteiro.md`.

## Antes de receber dados reais

- [ ] WhatsApp do 180 testado
- [ ] Textos do portal **[VALIDAR COM ADVOGADA] [VALIDAR COM PSICÓLOGA]**: ver `docs/etapa-1-telas-e-textos.md`
- [ ] Transferência internacional: o banco fica nos EUA (`us-west-2`) **[VALIDAR COM ADVOGADA]**
- [ ] Quem é o controlador dos dados, já que não há CNPJ **[VALIDAR COM ADVOGADA]**
- [ ] Prazos de guarda e exclusão, e o que fazer com o registro de acessos **[VALIDAR COM ADVOGADA]**
- [ ] Protocolo para menores de 18 **[VALIDAR COM ADVOGADA] [VALIDAR COM PSICÓLOGA]**
- [ ] Regras da OAB e do CFP para o atendimento voluntário **[VALIDAR COM ADVOGADA] [VALIDAR COM PSICÓLOGA]**
- [ ] Termo de sigilo assinado por todos, inclusive por quem administra o Supabase
- [ ] Teste de segurança feito por alguém de fora
- [ ] Backup do plano contratado conferido, com um teste de restauração
- [ ] Serviço próprio de e-mail (SMTP): o que vem com o Supabase envia poucas mensagens

## Limites conhecidos

- Quem administra o Supabase enxerga tudo, inclusive identidades, e essas consultas **não** aparecem no registro de acessos.
- Só alertas P0 geram aviso. Voluntários precisam abrir o portal para ver convites novos.
- A proteção contra robôs encarece envios em massa, mas não os impede por completo.
- As identidades ficam separadas e o disco do Supabase é criptografado, mas não há criptografia extra campo a campo.
- Comparar as estatísticas de um mês com as do seguinte pode revelar variações pequenas. Não publique séries mensais sem revisão.
- O Supabase registra o endereço IP de quem acessa nos registros técnicos dele, inclusive em relatos anônimos. Conferir por quanto tempo e informar na privacidade. **[VALIDAR COM ADVOGADA]**
- "Sair rápido" tira o portal do botão "voltar", mas não do histórico do navegador.
- O mapa compara grupos, lugares e períodos pelo texto: escritas diferentes aparecem separadas.
