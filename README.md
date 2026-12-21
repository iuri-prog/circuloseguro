# Círculo Seguro: portal da equipe

Área de voluntários, triagem e coordenação. **Não use dados reais** antes das revisões jurídica, psicológica e de segurança.

## Ver a demonstração

Precisa do Node.js 22 ou mais novo. Não usa internet nem Supabase; tudo é fictício e some ao recarregar.

```
npm install
npm start
```

Abra http://localhost:4173, escolha um perfil e use o código `000000`.

## Pastas

| Pasta | O que é |
|---|---|
| `portal/` | O site. É a **única** pasta que deve ir para a hospedagem |
| `supabase/` | Banco, permissões e configuração de acesso |
| `demo/` | Demonstração com dados fictícios. Nunca rode estes SQL no Supabase |
| `testes/` | `npm test` confere permissões e regras da fila no SQL real |

## Quem vê o quê

| | Coordenação | Triagem | Psicologia e jurídico | Divulgação |
|---|---|---|---|---|
| Fila e casos | Sim | Sim | Só convites e casos próprios | Não |
| Contato da vítima | Sim, com motivo | Sim, com motivo | Só após aceite e concordância | Não |
| Escolher voluntário, aprovar equipe, impedimentos | Sim | Não | Não | Não |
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

O Supabase Advisor mostra 24 avisos "Signed-In Users Can Execute SECURITY DEFINER Function". São esperados: essas funções são a única porta de entrada, e cada uma confere segundo fator, cadastro e perfil.

### Primeiras duas pessoas da coordenação

São necessárias duas, para que uma possa tratar um caso que cite a outra. Cada uma cria a conta em "Quero ser voluntário", confirma o e-mail e **para antes de preencher o cadastro**. Depois, no SQL Editor, rode uma vez para cada:

```sql
insert into privado.perfis (id, nome, papel, situacao)
select id, 'NOME DA PESSOA', 'coordenacao', 'ativo' from auth.users where email = 'EMAIL DA PESSOA';
```

### Celular perdido

Confirme a identidade da pessoa por outro meio. Depois, em Authentication > Users, remova o segundo fator dela. No próximo acesso, o portal pede um novo.

## Antes de receber dados reais

- [ ] Transferência internacional: o banco fica nos EUA (`us-west-2`) **[VALIDAR COM ADVOGADA]**
- [ ] Quem é o controlador dos dados, já que não há CNPJ **[VALIDAR COM ADVOGADA]**
- [ ] Prazos de guarda e exclusão, e o que fazer com o registro de acessos **[VALIDAR COM ADVOGADA]**
- [ ] Protocolo para menores de 18 **[VALIDAR COM ADVOGADA] [VALIDAR COM PSICÓLOGA]**
- [ ] Regras da OAB e do CFP para o atendimento voluntário **[VALIDAR COM ADVOGADA] [VALIDAR COM PSICÓLOGA]**
- [ ] Termo de sigilo assinado por todos, inclusive por quem administra o Supabase
- [ ] Teste de segurança feito por alguém de fora
- [ ] Backup do plano contratado conferido, com um teste de restauração
- [ ] Serviço próprio de e-mail (SMTP): o que vem com o Supabase envia poucas mensagens
- [ ] Hospedagem definida, com HTTPS, os cabeçalhos de `portal/_headers` e o endereço em `site_url` (`supabase/config.jsonc`)

## Limites conhecidos

- Quem administra o Supabase enxerga tudo, inclusive identidades, e essas consultas **não** aparecem no registro de acessos.
- As identidades ficam separadas e o disco do Supabase é criptografado, mas não há criptografia extra campo a campo.
- Ainda não há notificações: alertas P0 e convites só aparecem para quem abre o portal.
- O prazo de um convite vencido só volta à fila quando a triagem ou a coordenação abre a fila.
- Comparar as estatísticas de um mês com as do seguinte pode revelar variações pequenas. Não publique séries mensais sem revisão.
- Ainda não existem: portal público, relatos, pessoas apontadas, mapa de conexões e exportação para autoridades.
