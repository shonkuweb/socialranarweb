FROM node:20-alpine

WORKDIR /app

COPY server.js ./server.js
COPY logo.png ./public/logo.png
COPY index.html ./public/index.html
COPY waitlist ./public/waitlist
COPY privacy ./public/privacy
COPY delete-account ./public/delete-account
COPY child-safety ./public/child-safety

ENV PORT=80
ENV DATA_DIR=/data
EXPOSE 80

CMD ["node", "server.js"]
