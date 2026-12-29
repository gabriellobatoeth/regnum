# Publicação

O jogo é um único processo Node que entrega o site, a API e o WebSocket no mesmo domínio. Rode **uma instância só**: as partidas em andamento vivem na memória do processo, e o banco serve para recuperá-las após reinícios.

## Onde está hoje

https://regnum-10e6.onrender.com, no plano gratuito do Render, desde 29/12/2026. **O banco gratuito expira em 28/01/2027.** O repositório entrou no Render como público, sem a conta do GitHub conectada; por isso, enviar código ao `main` **não** publica sozinho. Use **Manual Deploy → Deploy latest commit** no painel. Partidas em andamento continuam na versão nova.

## Opções de hospedagem

| | Render, plano gratuito | Fly.io | VPS com Docker |
|---|---|---|---|
| Custo | Zero | Pago: cerca de US$ 4 por mês (máquina de 512 MB e volume de 1 GB) | O da VPS |
| Serve para | Mostrar e testar | Uso contínuo | Uso contínuo com controle total |
| Ponto fraco | Dorme após 15 min sem tráfego e leva cerca de 1 min para acordar. O PostgreSQL gratuito expira 30 dias após a criação | Exige a ferramenta `flyctl` | Você administra o servidor |
| Arquivo | `render.yaml` | `fly.toml` | `docker-compose.yml` |

Preços e limites consultados em 28/12/2026: [Render](https://render.com/docs/free), [Fly.io](https://fly.io/pricing/). O valor do Fly combina o preço oficial da máquina de 256 MB com o de memória adicional; confirme antes de contratar.

### Render

1. Suba este projeto para um repositório no GitHub.
2. No painel do Render: **New → Blueprint**, autorize o acesso ao repositório e confirme.
3. O Render lê `render.yaml`, cria o serviço e o banco na região Virginia, a mais próxima do Brasil, e informa o endereço `https://….onrender.com`.

Enquanto houver jogadores conectados e trocando mensagens, o serviço não dorme. Para uso real, passe o serviço e o banco para planos pagos.

### Fly.io

```bash
fly launch --copy-config --no-deploy
```

```bash
fly volumes create dados --size 1 --region gru
```

```bash
fly deploy --ha=false
```

O nome `regnum` pode já estar em uso. Nesse caso, o `fly launch` propõe outro. `--ha=false` impede a criação de uma segunda máquina.

### VPS

Aponte o domínio para o servidor, copie `.env.example` para `.env`, preencha `DOMAIN` e `POSTGRES_PASSWORD` e execute:

```bash
docker compose up -d --build
```

O Caddy obtém e renova o certificado HTTPS.

## Código-fonte

A GPL-3.0 exige oferecer o código a quem recebe o jogo, e abrir a página já é recebê-lo. Informe o endereço do repositório público em `VITE_SOURCE_URL` **na compilação** (no Render, já está em `render.yaml`; no Fly, em `[build.args]`; na VPS, no `.env`). O link aparece em "Licenças e créditos".

## Validar depois de publicar

```bash
REGNUM_URL=https://seu-endereco npm run test:publicado
```

O teste abre dois navegadores independentes no endereço público, cria a sala, entra pelo convite, joga, atualiza as duas páginas, confere que a conexão usa WSS e que uma terceira pessoa é barrada. Só depois disso o item "URL pública efetivamente testada" pode ser marcado.

Faça também uma partida entre dois aparelhos em redes diferentes, por exemplo computador no Wi-Fi e celular no 4G.

## Operação

- **Atualizações:** ao receber SIGTERM, o servidor congela os relógios e grava as partidas. Ao voltar, elas continuam de onde pararam.
- **Saúde:** `GET /api/health`.
- **IP do visitante:** o limite de requisições é por IP. No Render e no Fly, ele vem do cabeçalho gravado pela borda (`CLIENT_IP_HEADER`). Na VPS, `TRUST_PROXY` precisa corresponder ao número de proxies à frente. Se estiver errado, todos os jogadores dividem a mesma cota, e o sintoma é "muitas tentativas" ao criar salas com pouca gente. No Render real, a cota por IP foi verificada, e um IP forjado não a burla.
- **Dados:** partidas encerradas são apagadas após 30 dias. Salas sem atividade expiram antes disso, em no máximo 15 dias.
