export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { getProductImage, isValidProductImageId } from "@/lib/product-images";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;

    if (!isValidProductImageId(id)) {
      return new Response("Image not found", { status: 404 });
    }

    const file = await getProductImage(id);

    if (!file) {
      return new Response("Image not found", { status: 404 });
    }

    return new Response(new Uint8Array(file.data), {
      headers: {
        "Content-Type": file.contentType,
        "Content-Length": String(file.size),
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch (e) {
    console.error(
      "Product image read failed:",
      e instanceof Error ? e.message : e,
    );

    return new Response("Image not found", { status: 404 });
  }
}
