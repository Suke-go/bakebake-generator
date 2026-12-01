import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

/**
 * One collection image as a plain image file, so /collection can lazy-load
 * each tile instead of pulling every image inside one database response.
 * Reads the same public column the collection page showed before.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/;

export async function GET(request: Request) {
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!UUID.test(id)) return new NextResponse(null, { status: 404 });

    const { data, error } = await supabase
        .from('surveys')
        .select('yokai_image_b64')
        .eq('id', id)
        .not('yokai_name', 'is', null)
        .maybeSingle();
    if (error) return new NextResponse(null, { status: 502 });

    const match = typeof data?.yokai_image_b64 === 'string' ? DATA_URL.exec(data.yokai_image_b64) : null;
    if (!match) return new NextResponse(null, { status: 404 });

    return new NextResponse(Buffer.from(match[2], 'base64'), {
        headers: {
            'Content-Type': match[1],
            // A remade image replaces the old one under the same id, so the
            // cache stays short and is refreshed in the background.
            'Cache-Control': 'public, max-age=600, s-maxage=600, stale-while-revalidate=604800',
        },
    });
}
