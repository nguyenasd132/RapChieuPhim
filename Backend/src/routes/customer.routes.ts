import { ServerResponse } from 'node:http';
import { json } from '../common/http.js';
import { CustomerService } from '../services/customer.service.js';

export class CustomerRoutes {
  constructor(private readonly service = new CustomerService()) {}

  publicCatalog() {
    return this.service.publicCatalog();
  }

  async handle(res: ServerResponse, url: URL, route: string, actor: string, data: Record<string, unknown>): Promise<boolean> {
    switch (route) {
      case 'GET /orders':
        json(res, 200, await this.service.listOrders(actor));
        return true;
      case 'GET /screenings':
        json(res, 200, await this.service.listScreenings(actor, url.searchParams.get('exchange')));
        return true;
      case 'GET /seats':
        json(res, 200, await this.service.listSeats(url.searchParams.get('screening'), url.searchParams.get('map')));
        return true;
      case 'GET /products':
        json(res, 200, await this.service.listProducts(url.searchParams.get('screening')));
        return true;
      case 'POST /orders':
        json(res, 201, await this.service.createOrder(actor, data));
        return true;
      case 'POST /payment/pay':
        json(res, 200, await this.service.payDemoOrder(actor, data));
        return true;
      case 'POST /requests':
        json(res, 201, await this.service.createRequest(actor, data));
        return true;
      case 'GET /qr': {
        const svg = await this.service.generateQrSvg(url.searchParams.get('order'), url.searchParams.get('ticket'), actor);
        res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
        res.end(svg);
        return true;
      }
      case 'GET /complaints':
        json(res, 200, await this.service.listComplaints(actor));
        return true;
      case 'POST /complaints':
        json(res, 201, await this.service.createComplaint(actor, data));
        return true;
      default:
        return false;
    }
  }
}
