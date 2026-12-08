export const runtime = "nodejs";
export const dynamic = "force-dynamic";

import { getStoreUser } from "@/app/auth";
import { saveProductImage } from "@/lib/product-images";
import { isValidOrigin } from "@/lib/request-origin";

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const out = (data: unknown, status = 200) =>
  Response.json(data, { status });

export async function POST(req: Request) {
  try {
    if (!isValidOrigin(req)) {
      return out({ error: "Invalid request origin" }, 403);
    }

    const user = await getStoreUser();
    if (!user) return out({ error: "Please sign in to continue." }, 401);

    const admin =
      user.email.toLowerCase() ===
      String(process.env.ADMIN_EMAIL || "").toLowerCase();

    if (!admin) {
      return out({ error: "Administrator access required" }, 403);
    }

    const form = await req.formData();
    const image = form.get("image");

    if (!(image instanceof File)) {
      return out({ error: "Choose an image to upload." }, 400);
    }

    if (!ALLOWED_IMAGE_TYPES.has(image.type)) {
      return out(
        { error: "Only JPG, PNG, WEBP and GIF images are allowed." },
        400,
      );
    }

    if (image.size <= 0 || image.size > MAX_IMAGE_SIZE) {
      return out({ error: "Image must be smaller than 5 MB." }, 413);
    }

    const buffer = Buffer.from(await image.arrayBuffer());
    const safeName = image.name
      .replace(/[^a-zA-Z0-9._-]/g, "-")
      .slice(-120);

    const saved = await saveProductImage({
      filename: `${crypto.randomUUID()}-${safeName || "product-image"}`,
      contentType: image.type,
      data: buffer,
      uploadedBy: user.userId,
    });

    return out({
      ok: true,
      url: `/api/shop/image/${saved.id}`,
    });
  } catch (e) {
    console.error(
      "Product image upload failed:",
      e instanceof Error ? e.message : e,
    );

    return out({ error: "Unable to upload image." }, 500);
  }
}
