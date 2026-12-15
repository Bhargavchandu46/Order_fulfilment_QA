// Local demo API and static UI. No production or clinical data.
const express = require('express');
const path = require('path');
const { init } = require('./db');
const service = require('./fulfilment');
init(); // synthetic demo is intentionally reset on startup
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname,'public')));
app.get('/api/inventory', (req,res) => res.json(service.inventory()));
app.get('/api/orders', (req,res) => res.json(service.listOrders(req.query.status)));
app.get('/api/orders/:id', (req,res) => res.json(service.getOrder(req.params.id)));
app.post('/api/orders', (req,res) => res.status(201).json(service.createOrder(req.body)));
app.post('/api/orders/:id/:action', (req,res) => res.json(service.transition(req.params.id,req.params.action)));
app.get('/api/reports/revenue', (req,res) => res.json(service.revenue()));
if (process.env.ENABLE_TEST_RESET === '1') app.post('/api/test/reset',(req,res) => { init(); res.json({ok:true}); });
app.use('/api',(req,res) => res.status(404).json({error:'Endpoint not found'}));
app.use((err,req,res,next) => {
  if (res.headersSent) return next(err);
  if (err instanceof service.BusinessError) return res.status(err.status).json({error:err.message,...err.details});
  if (err.type === 'entity.parse.failed') return res.status(400).json({error:'Invalid JSON'});
  if (err.type === 'entity.too.large') return res.status(413).json({error:'Request body too large'});
  console.error(err); res.status(500).json({error:'Internal server error'});
});
const port = Number(process.env.PORT || 3000);
app.listen(port,'127.0.0.1',() => console.log(`Healthcare app running on http://127.0.0.1:${port}`));
