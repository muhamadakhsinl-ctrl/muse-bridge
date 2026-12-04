FROM node:24-alpine
WORKDIR /app
COPY server.js supabase.js dashboard.html board.html chat.html manifest.json sw.js icon-192.png icon-512.png ./
RUN mkdir -p /app/data
ENV PORT=8080 HOST=0.0.0.0
EXPOSE 8080
CMD ["node", "server.js"]
