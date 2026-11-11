# Imagem base oficial do Node.js
FROM node:18

# Definir diretório de trabalho dentro do container
WORKDIR /usr/src/app

# Copiar arquivos de dependências
COPY package*.json ./

# Instalar dependências
RUN npm install

# Copiar o restante do código
COPY . .

# Expor a porta usada pelo servidor
EXPOSE 8080

# Comando para iniciar a aplicação
CMD ["node", "server.js"]
