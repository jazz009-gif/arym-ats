// ARYM ATS frontend — PM2 alternative to systemd (Node.js process manager)
//   npm i -g pm2
//   cp deploy/ecosystem.config.js /opt/arym/frontend/
//   cd /opt/arym/frontend && pm2 start ecosystem.config.js && pm2 save
//   pm2 startup   # boot par auto-start
// NOTE: backend (Python) PM2 par mat chalao — uske liye systemd units hain
// (deploy/arym-backend.service, deploy/arym-worker.service).
module.exports = {
  apps: [
    {
      name: "arym-frontend",
      cwd: "/opt/arym/frontend",
      script: "server.js", // Next.js standalone output
      instances: 1,
      autorestart: true,
      max_memory_restart: "512M",
      env: {
        NODE_ENV: "production",
        PORT: 3000,
        HOSTNAME: "127.0.0.1",
        // sirf record ke liye — standalone server build ke waqt fix hue target
        // ko use karta hai (build: BACKEND_INTERNAL_URL=... npm run build)
        BACKEND_INTERNAL_URL: "http://127.0.0.1:8000",
      },
    },
  ],
};
