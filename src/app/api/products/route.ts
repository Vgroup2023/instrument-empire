import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { createProduct, listProducts, listProductsPage, type CreateProductInput } from '@/lib/accounting/products';
import { parsePaging } from '@/lib/paging';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(request: NextRequest) {
  try {
    const paging = parsePaging(request.nextUrl.searchParams);
    if (paging) {
      const { items, total } = await listProductsPage(paging.limit, paging.offset);
      return NextResponse.json({ products: items, total });
    }
    const products = await listProducts();
    return NextResponse.json({ products });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePOST(request: NextRequest) {
  try {
    const body = (await readJson(request)) as unknown as CreateProductInput;
    if (!body.name) {
      return NextResponse.json({ error: 'A product/service name is required.' }, { status: 400 });
    }
    if (!body.incomeAccountId) {
      return NextResponse.json({ error: 'Choose which income account this posts to.' }, { status: 400 });
    }
    const product = await createProduct(body);
    return NextResponse.json({ product });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'product', method: 'GET' }, handleGET);
export const POST = guarded({ resource: 'product', method: 'POST' }, handlePOST);
