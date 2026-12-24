import "dotenv/config";
import { ObjectId } from "mongodb";
import { connectDB, closeDB, getDB } from "../config/db.js";

type DemoCategory = {
  name: string;
  slug: string;
  description: string;
  image: string;
};

type DemoProduct = {
  demoSeedKey: string;
  title: string;
  description: string;
  price: number;
  currency: string;
  condition: string;
  categorySlug: string;
  location: string;
  quantity: number;
  image: string;
  images: string[];
};

const DEMO_SELLER_EMAIL = "demo-seller@sellkoro.local";
const DEMO_SELLER_NAME = "SellKoro Demo Seller";

const categories: DemoCategory[] = [
  { name: "Electronics", slug: "electronics", description: "Pre-owned phones, laptops, audio gear, and everyday tech.", image: "https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=1200&q=80" },
  { name: "Furniture", slug: "furniture", description: "Second-hand desks, chairs, and home furniture in usable condition.", image: "https://images.unsplash.com/photo-1524758631624-e2822e304c36?auto=format&fit=crop&w=1200&q=80" },
  { name: "Fashion & Clothing", slug: "fashion-clothing", description: "Clothing and wearable items ready for a second life.", image: "https://images.unsplash.com/photo-1523381210434-271e8be1f52b?auto=format&fit=crop&w=1200&q=80" },
  { name: "Books & Education", slug: "books-education", description: "Books and learning materials for study and personal growth.", image: "https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?auto=format&fit=crop&w=1200&q=80" },
  { name: "Home & Kitchen", slug: "home-kitchen", description: "Useful home and kitchen items for daily living.", image: "https://images.unsplash.com/photo-1609347744403-2306e8a9ae27?auto=format&fit=crop&w=1200&q=80" },
  { name: "Sports & Outdoors", slug: "sports-outdoors", description: "Outdoor and fitness gear for active routines.", image: "https://images.unsplash.com/photo-1517649763962-0c623066013b?auto=format&fit=crop&w=1200&q=80" },
  { name: "Toys & Games", slug: "toys-games", description: "Games and play items for fun and family time.", image: "https://images.unsplash.com/photo-1515488042361-ee00e0ddd4e4?auto=format&fit=crop&w=1200&q=80" },
  { name: "Accessories", slug: "accessories", description: "Everyday accessories including bags, watches, and small essentials.", image: "https://images.unsplash.com/photo-1523170335258-f5ed11844a49?auto=format&fit=crop&w=1200&q=80" },
];

const products: DemoProduct[] = [
  { demoSeedKey: "demo-iphone-13", title: "Apple iPhone 13 (128GB, Midnight)", description: "Pre-owned iPhone 13 in good working condition. Battery health is solid for daily use, with normal signs of wear on the frame. Includes the phone only; fully reset and ready for a new owner.", price: 420, currency: "USD", condition: "good", categorySlug: "electronics", location: "Auckland, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1632661674596-df8be070a5c5?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1632661674596-df8be070a5c5?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-galaxy-tab-s8", title: "Samsung Galaxy Tab S8 (Wi-Fi)", description: "Used Galaxy Tab S8 with a clean screen and responsive S Pen support. Great for note-taking, streaming, and light work. Minor cosmetic marks on the back cover.", price: 390, currency: "USD", condition: "good", categorySlug: "electronics", location: "Wellington, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-dell-latitude", title: "Dell Latitude 5420 Laptop (14-inch)", description: "Reliable Dell Latitude laptop suitable for study, office work, and browsing. Professionally cleaned, keyboard and trackpad work well. Shows light wear from previous business use.", price: 480, currency: "USD", condition: "used", categorySlug: "electronics", location: "Christchurch, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-sony-headphones", title: "Sony WH-CH720N Wireless Headphones", description: "Lightweight Sony wireless headphones with active noise cancelling. Ear cushions are clean and sound is clear. Includes charging cable; no original box.", price: 85, currency: "USD", condition: "like new", categorySlug: "electronics", location: "Auckland, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-ikea-study-desk", title: "IKEA LINNMON Study Desk (White)", description: "Sturdy IKEA study desk with a clean white top. Ideal for a student room or home office. Disassembled for easy pickup; minor surface marks from normal use.", price: 60, currency: "USD", condition: "used", categorySlug: "furniture", location: "Hamilton, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1518455027359-f3f8164ba6bd?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1518455027359-f3f8164ba6bd?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-office-chair", title: "Ergonomic Office Chair with Lumbar Support", description: "Comfortable ergonomic office chair with adjustable height and lumbar support. Mesh back is intact and wheels roll smoothly. A practical choice for home office use.", price: 120, currency: "USD", condition: "good", categorySlug: "furniture", location: "Auckland, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1580480055273-228ff5388ef8?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1580480055273-228ff5388ef8?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-mountain-bike", title: "Trek Marlin Mountain Bicycle (Medium Frame)", description: "Pre-owned mountain bike suitable for commuting and weekend trails. Gears shift smoothly and brakes were recently checked. Some cosmetic scratches on the frame.", price: 320, currency: "USD", condition: "good", categorySlug: "sports-outdoors", location: "Tauranga, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1576435728678-68d0fbf94e91?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1576435728678-68d0fbf94e91?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-winter-jacket", title: "Men's Winter Jacket (Size L)", description: "Warm men's winter jacket in black, size large. Clean and well kept with no tears. Ideal for cold weather and daily wear.", price: 45, currency: "USD", condition: "good", categorySlug: "fashion-clothing", location: "Dunedin, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1674126178159-9354f2a29c84?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1674126178159-9354f2a29c84?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-handbag", title: "Women's Leather Shoulder Handbag", description: "Pre-owned leather shoulder handbag in a neutral brown tone. Zipper and strap are in good condition. A practical everyday bag with light signs of use.", price: 55, currency: "USD", condition: "good", categorySlug: "accessories", location: "Auckland, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1584917865442-de89df76afd3?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-js-book", title: "Eloquent JavaScript (3rd Edition) Book", description: "Used programming book in readable condition. Covers modern JavaScript fundamentals and practical exercises. A few highlighted pages, no missing pages.", price: 25, currency: "USD", condition: "used", categorySlug: "books-education", location: "Wellington, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-grammar-book", title: "English Grammar in Use (Study Book)", description: "Pre-owned English grammar study book, useful for students and self-learners. Clean cover and intact pages with minor pencil notes on a few exercises.", price: 18, currency: "USD", condition: "good", categorySlug: "books-education", location: "Christchurch, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-coffee-machine", title: "Breville Drip Coffee Machine", description: "Used Breville drip coffee machine, cleaned and tested. Makes consistent coffee for home or office. Includes the glass carafe and filter basket.", price: 70, currency: "USD", condition: "good", categorySlug: "home-kitchen", location: "Auckland, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-kitchen-blender", title: "NutriBullet Kitchen Blender", description: "Compact kitchen blender for smoothies and meal prep. Blades and cup are in good condition. Light cosmetic wear from normal use.", price: 35, currency: "USD", condition: "used", categorySlug: "home-kitchen", location: "Hamilton, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1570222094114-d054a817e56b?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1570222094114-d054a817e56b?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-football", title: "Adidas Training Football (Size 5)", description: "Used size 5 football suitable for training and casual matches. Holds air well and has visible but normal play wear.", price: 20, currency: "USD", condition: "used", categorySlug: "sports-outdoors", location: "Napier, NZ", quantity: 2, image: "https://images.unsplash.com/photo-1614632537423-1e6c2e7e0aab?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1614632537423-1e6c2e7e0aab?auto=format&fit=crop&w=1200&q=80"] },
  { demoSeedKey: "demo-digital-camera", title: "Canon EOS M50 Mirrorless Camera", description: "Pre-owned Canon EOS M50 mirrorless camera body in good condition. Great for beginner photography and video. Screen and controls work properly; includes body only.", price: 450, currency: "USD", condition: "good", categorySlug: "electronics", location: "Auckland, NZ", quantity: 1, image: "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1200&q=80", images: ["https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1200&q=80"] },
];

function requireSafeEnvironment() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed demo data when NODE_ENV=production.");
  }
  if (process.env.ALLOW_DEMO_SEED !== "true") {
    throw new Error(
      "Demo seeding requires explicit opt-in. Set ALLOW_DEMO_SEED=true in your environment for a local/demo database, then run npm run seed:demo again."
    );
  }
  const dbName = process.env.DB_NAME || "sellkoro";
  const uri = process.env.MONGODB_URI || "";
  if (!uri) throw new Error("MONGODB_URI is not configured.");
  console.log("Demo seed target: db=" + dbName + " (ALLOW_DEMO_SEED=true, NODE_ENV=" + (process.env.NODE_ENV || "(not set)") + ")");
}

async function ensureDemoSeller() {
  const users = getDB().collection("user");
  const existing = await users.findOne({ email: DEMO_SELLER_EMAIL }, { projection: { _id: 1, role: 1, sellerStatus: 1 } });
  if (existing) {
    const id = existing._id instanceof ObjectId ? existing._id : new ObjectId(String(existing._id));
    if (existing.role !== "seller" || existing.sellerStatus !== "approved") {
      await users.updateOne({ _id: id, email: DEMO_SELLER_EMAIL }, { $set: { role: "seller", sellerStatus: "approved", updatedAt: new Date() } });
      console.log("Updated existing demo seller record to approved seller state.");
    } else {
      console.log("Demo seller already exists.");
    }
    return id;
  }

  const now = new Date();
  const doc = {
    _id: new ObjectId(),
    name: DEMO_SELLER_NAME,
    email: DEMO_SELLER_EMAIL,
    emailVerified: false,
    image: null,
    createdAt: now,
    updatedAt: now,
    role: "seller",
    sellerStatus: "approved",
    demoSeed: true,
  };
  await users.insertOne(doc);
  console.log("Created demo seller: " + DEMO_SELLER_EMAIL);
  return doc._id;
}

async function seedCategories() {
  const col = getDB().collection("categories");
  let created = 0;
  let skipped = 0;
  const bySlug = new Map<string, { _id: ObjectId; name: string; slug: string }>();

  for (const cat of categories) {
    const nameKey = cat.name.toLocaleLowerCase("en-US");
    const existing = await col.findOne({ $or: [{ slug: cat.slug }, { nameKey }] }, { projection: { _id: 1, name: 1, slug: 1 } });
    if (existing) {
      bySlug.set(cat.slug, { _id: existing._id as ObjectId, name: String(existing.name), slug: String(existing.slug) });
      skipped++;
      continue;
    }
    const now = new Date();
    const doc = { name: cat.name, nameKey, slug: cat.slug, description: cat.description, image: cat.image, isActive: true, demoSeed: true, createdAt: now, updatedAt: now };
    const result = await col.insertOne(doc);
    bySlug.set(cat.slug, { _id: result.insertedId, name: cat.name, slug: cat.slug });
    created++;
  }
  return { created, skipped, bySlug };
}

async function seedProducts(sellerId: ObjectId, categoriesBySlug: Map<string, { _id: ObjectId; name: string; slug: string }>) {
  const col = getDB().collection("products");
  let created = 0;
  let skipped = 0;

  for (const p of products) {
    const existing = await col.findOne({ demoSeedKey: p.demoSeedKey }, { projection: { _id: 1 } });
    if (existing) { skipped++; continue; }

    const category = categoriesBySlug.get(p.categorySlug);
    if (!category) throw new Error("Missing category for demo product " + p.demoSeedKey + ": " + p.categorySlug);

    const now = new Date();
    const doc = {
      demoSeed: true,
      demoSeedKey: p.demoSeedKey,
      title: p.title,
      description: p.description,
      price: p.price,
      currency: p.currency,
      condition: p.condition,
      category: category.name,
      categoryId: category._id.toHexString(),
      categorySlug: category.slug,
      location: p.location,
      quantity: p.quantity,
      image: p.image,
      images: p.images,
      sellerId: sellerId.toHexString(),
      approvalStatus: "approved",
      listingStatus: "approved",
      status: "approved",
      isApproved: true,
      isActive: true,
      featured: ["demo-iphone-13", "demo-dell-latitude", "demo-mountain-bike", "demo-digital-camera"].includes(p.demoSeedKey),
      isFeatured: ["demo-iphone-13", "demo-dell-latitude", "demo-mountain-bike", "demo-digital-camera"].includes(p.demoSeedKey),
      createdAt: now,
      updatedAt: now,
    };
    await col.insertOne(doc);
    created++;
  }
  return { created, skipped };
}

async function repairBrokenDemoImages() {
  const brokenCategoryImage = "https://images.unsplash.com/photo-1556911220-bffba0dcb6e7?auto=format&fit=crop&w=1200&q=80";
  const brokenJacketImage = "https://images.unsplash.com/photo-1544923246-77307dd654ca?auto=format&fit=crop&w=1200&q=80";
  const homeKitchen = categories.find((cat) => cat.slug === "home-kitchen");
  const jacket = products.find((product) => product.demoSeedKey === "demo-winter-jacket");
  if (!homeKitchen || !jacket) return;

  const categoryResult = await getDB().collection("categories").updateMany(
    { demoSeed: true, image: brokenCategoryImage },
    { $set: { image: homeKitchen.image, updatedAt: new Date() } }
  );
  const productResult = await getDB().collection("products").updateMany(
    { demoSeed: true, $or: [{ image: brokenJacketImage }, { images: brokenJacketImage }] },
    { $set: { image: jacket.image, images: jacket.images, description: jacket.description, updatedAt: new Date() } }
  );
  return { categories: categoryResult.modifiedCount, products: productResult.modifiedCount };
}

async function main() {
  requireSafeEnvironment();
  await connectDB();
  try {
    const sellerId = await ensureDemoSeller();
    const categoryResult = await seedCategories();
    const productResult = await seedProducts(sellerId, categoryResult.bySlug);
    const repairedImages = await repairBrokenDemoImages();

    const [categoryCount, productCount, approvedVisibleCount] = await Promise.all([
      getDB().collection("categories").countDocuments(),
      getDB().collection("products").countDocuments(),
      getDB().collection("products").countDocuments({ $or: [{ approvalStatus: "approved" }, { listingStatus: "approved" }, { status: "approved" }] }),
    ]);

    console.log("Demo seed complete.");
    console.log(JSON.stringify({
      categories: { created: categoryResult.created, skipped: categoryResult.skipped, totalInDb: categoryCount },
      products: { created: productResult.created, skipped: productResult.skipped, totalInDb: productCount, approvedVisibleInDb: approvedVisibleCount },
      repairedDemoImages: repairedImages,
      demoSellerEmail: DEMO_SELLER_EMAIL,
    }, null, 2));
  } finally {
    await closeDB();
  }
}

main().catch((error) => {
  console.error("Demo seed failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
