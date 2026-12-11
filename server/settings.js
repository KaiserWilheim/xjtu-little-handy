module.exports = {
  flowFile: 'flows/xjtu-schedule.json',
  uiHost: '127.0.0.1',
  uiPort: 1880,
  httpNodeCors: {
    origin: '*',
    methods: 'GET,POST,OPTIONS',
    allowedHeaders: 'Content-Type,Authorization',
    maxAge: 86400,
  },
  functionExternalModules: true,
  functionGlobalContext: {
    // Node-RED 只负责 HTTP 入口；业务逻辑集中在这个模块里，便于测试和复用。
    api: require('/opt/xjtu-schedule-server/lib/api.js'),
  },
  logging: {
    console: {
      level: 'info',
      metrics: false,
      audit: false,
    },
  },
  editorTheme: {
    projects: {
      enabled: false,
    },
  },
};
