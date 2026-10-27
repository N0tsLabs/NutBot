/**
 * PM2 配置：把坚果助手服务器当成一个普通 Node 进程常驻。
 *
 * 首次初始化（设置密码）请手动跑一次：
 *   node bin/n0ts.js server --password '你的密码' \
 *     --public-url http://1.2.3.4:17890 --host 0.0.0.0 --port 17890
 * 看到「服务器已启动」后 Ctrl+C。
 *
 * 之后用：
 *   pm2 start deploy/ecosystem.config.cjs
 *   pm2 save && pm2 startup
 *
 * 密码只在首次初始化时需要，PM2 配置里不用保存它。
 */
module.exports = {
  apps: [
    {
      name: 'n0ts',
      cwd: __dirname + '/..',
      script: 'bin/n0ts.js',
      args: 'server --host 0.0.0.0 --port 17890 --public-url http://1.2.3.4:17890',
      interpreter: 'node',
      env: {
        N0TS_HOME: '/opt/n0ts-data',
        N0TS_LOG_LEVEL: 'info',
      },
      max_memory_restart: '400M',
      restart_delay: 3000,
      autorestart: true,
      out_file: './logs/n0ts.out.log',
      error_file: './logs/n0ts.err.log',
      time: true,
    },
  ],
};
