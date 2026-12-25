import { createProductInDB, findAdminProductById, getProductByIdFromDB, listAdminProducts, reviewPendingProduct, searchPublicProducts, updateProductInDB, deleteProductFromDB, listSellerProducts, } from "./model.js";
import { hasOnlyListingFields, toPublicProduct, validateListingInput } from "./public-fields.js";
// Validate MongoDB ObjectId
function isValidProductId(id) {
    return /^[0-9a-fA-F]{24}$/.test(id);
}
function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}
function isDuplicateQueryValue(value) {
    return value !== undefined && typeof value !== "string";
}
function parseAdminPage(req) {
    const rawPage = req.query.page;
    const rawLimit = req.query.limit;
    if (isDuplicateQueryValue(rawPage) || isDuplicateQueryValue(rawLimit)) {
        return undefined;
    }
    const page = rawPage === undefined ? 1 : Number(rawPage);
    const limit = rawLimit === undefined ? 25 : Number(rawLimit);
    if (!Number.isSafeInteger(page) ||
        !Number.isSafeInteger(limit) ||
        page < 1 ||
        page > 100_000 ||
        limit < 1 ||
        limit > 100) {
        return undefined;
    }
    return { page, limit };
}
function safeAdminProduct(product) {
    const privateFields = new Set([
        "sellerEmail",
        "sellerPhone",
        "email",
        "phone",
        "nid",
        "identityDocument",
        "identityDocumentEncrypted",
        "password",
    ]);
    return Object.fromEntries(Object.entries(product).filter(([key]) => !privateFields.has(key)));
}
function getReviewerId(req) {
    const id = req.user?.sub;
    return typeof id === "string" && /^[0-9a-fA-F]{24}$/.test(id)
        ? id
        : undefined;
}
export async function getAdminProducts(req, res) {
    const pagination = parseAdminPage(req);
    const rawStatus = req.query.status;
    if (!pagination) {
        res.status(400).json({
            success: false,
            message: "Invalid pagination values",
        });
        return;
    }
    if (isDuplicateQueryValue(rawStatus)) {
        res.status(400).json({
            success: false,
            message: "status must be a single value",
        });
        return;
    }
    const validStatuses = [
        "pending",
        "approved",
        "rejected",
    ];
    if (rawStatus !== undefined &&
        !validStatuses.includes(rawStatus)) {
        res.status(400).json({
            success: false,
            message: "Invalid listing status",
        });
        return;
    }
    try {
        const result = await listAdminProducts(rawStatus, pagination.page, pagination.limit);
        res.status(200).json({
            success: true,
            data: result.data.map((product) => safeAdminProduct(product)),
            pagination: {
                ...pagination,
                totalItems: result.totalItems,
                totalPages: Math.ceil(result.totalItems / pagination.limit),
            },
        });
    }
    catch {
        console.error("Admin product list failed");
        res.status(500).json({
            success: false,
            message: "Could not retrieve listings",
        });
    }
}
export async function getAdminProduct(req, res) {
    const id = req.params.id;
    if (typeof id !== "string" || !isValidProductId(id)) {
        res.status(400).json({ success: false, message: "Invalid listing ID" });
        return;
    }
    try {
        const product = await findAdminProductById(id);
        if (!product) {
            res.status(404).json({ success: false, message: "Listing not found" });
            return;
        }
        res.status(200).json({
            success: true,
            data: safeAdminProduct(product),
        });
    }
    catch {
        console.error("Admin product detail lookup failed");
        res.status(500).json({
            success: false,
            message: "Could not retrieve listing",
        });
    }
}
async function reviewProduct(req, res, status) {
    const id = req.params.id;
    if (typeof id !== "string" || !isValidProductId(id)) {
        res.status(400).json({ success: false, message: "Invalid listing ID" });
        return;
    }
    const reviewerId = getReviewerId(req);
    if (!reviewerId) {
        res.status(401).json({
            success: false,
            message: "A valid authenticated admin is required",
        });
        return;
    }
    let rejectionReason;
    if (status === "approved") {
        if (req.body !== undefined &&
            (!isRecord(req.body) || Object.keys(req.body).length > 0)) {
            res.status(400).json({
                success: false,
                message: "Approval does not accept listing data",
            });
            return;
        }
    }
    else {
        if (!isRecord(req.body) || Object.keys(req.body).some((key) => key !== "reason")) {
            res.status(400).json({
                success: false,
                message: "A rejection reason is required",
            });
            return;
        }
        const reason = req.body.reason;
        if (typeof reason !== "string" ||
            reason.trim().length === 0 ||
            reason.trim().length > 1000) {
            res.status(400).json({
                success: false,
                message: "Rejection reason must be between 1 and 1000 characters",
            });
            return;
        }
        rejectionReason = reason.trim();
    }
    try {
        const updated = await reviewPendingProduct(id, status, reviewerId, rejectionReason);
        if (!updated) {
            const current = await findAdminProductById(id);
            if (!current) {
                res.status(404).json({ success: false, message: "Listing not found" });
                return;
            }
            res.status(409).json({
                success: false,
                message: "Only pending listings can be reviewed",
            });
            return;
        }
        res.status(200).json({
            success: true,
            message: status === "approved" ? "Listing approved" : "Listing rejected",
            data: safeAdminProduct(updated),
        });
    }
    catch {
        console.error(`Admin product ${status} operation failed`);
        res.status(500).json({
            success: false,
            message: `Could not ${status === "approved" ? "approve" : "reject"} listing`,
        });
    }
}
export async function approveProduct(req, res) {
    await reviewProduct(req, res, "approved");
}
export async function rejectProduct(req, res) {
    await reviewProduct(req, res, "rejected");
}
// CREATE PRODUCT
export async function createProduct(req, res) {
    try {
        const body = req.body;
        if (!body ||
            typeof body !== "object" ||
            Array.isArray(body) ||
            Object.keys(body).length === 0) {
            res.status(400).json({
                message: "Product data is required",
            });
            return;
        }
        const serverManagedFields = [
            "sellerId",
            "buyerId",
            "approvalStatus",
            "listingStatus",
            "status",
            "isApproved",
            "isActive",
            "featured",
            "isFeatured",
            "_id",
            "createdAt",
            "updatedAt",
        ];
        if (serverManagedFields.some((field) => field in body)) {
            res.status(400).json({
                success: false,
                message: "Listing ownership and moderation fields are server managed",
            });
            return;
        }
        if (!hasOnlyListingFields(body)) {
            res.status(400).json({
                success: false,
                message: "Listing contains unsupported fields",
            });
            return;
        }
        const validated = validateListingInput(body, false);
        if ("error" in validated) {
            res.status(400).json({ success: false, message: validated.error });
            return;
        }
        const productData = {
            ...validated.data,
            sellerId: req.user?.sub,
            approvalStatus: "pending",
            status: "pending",
            createdAt: new Date(),
        };
        const result = await createProductInDB(productData);
        res.status(201).json({
            success: true,
            message: "Product created successfully",
            insertedId: result.insertedId,
        });
    }
    catch {
        res.status(500).json({
            message: "Failed to create product",
        });
    }
}
// GET ALL PRODUCTS
export async function getAllProducts(req, res) {
    await listPublicProducts(req, res);
}
export async function getMyListings(req, res) {
    const sellerId = req.user?.sub;
    const pagination = parseAdminPage(req);
    const rawStatus = req.query.status;
    if (!sellerId || !isValidProductId(sellerId)) {
        res.status(401).json({ success: false, message: "A valid seller session is required" });
        return;
    }
    if (!pagination || isDuplicateQueryValue(rawStatus)) {
        res.status(400).json({ success: false, message: "Invalid pagination or status" });
        return;
    }
    if (rawStatus !== undefined && (typeof rawStatus !== "string" || !["pending", "approved", "rejected"].includes(rawStatus))) {
        res.status(400).json({ success: false, message: "Invalid listing status" });
        return;
    }
    try {
        const result = await listSellerProducts(sellerId, typeof rawStatus === "string" ? rawStatus : undefined, pagination.page, pagination.limit);
        res.status(200).json({
            success: true,
            data: result.data,
            pagination: { ...pagination, totalItems: result.totalItems, totalPages: Math.ceil(result.totalItems / pagination.limit) },
        });
    }
    catch {
        console.error("Seller listing retrieval failed");
        res.status(500).json({ success: false, message: "Could not retrieve your listings" });
    }
}
export async function getFeaturedProducts(req, res) {
    await listPublicProducts(req, res, true);
}
export async function searchProducts(req, res) {
    const search = readQueryString(req, "search");
    const q = readQueryString(req, "q");
    if (search === null || q === null) {
        res.status(400).json({
            success: false,
            message: "search and q must each be a single string",
        });
        return;
    }
    if (!search && !q) {
        res.status(400).json({
            success: false,
            message: "A search or q query parameter is required",
        });
        return;
    }
    await listPublicProducts(req, res, false, search || q);
}
function readQueryString(req, key) {
    const value = req.query[key];
    if (value === undefined)
        return undefined;
    return typeof value === "string" ? value : null;
}
function parseNumberQuery(req, key, integer) {
    const value = readQueryString(req, key);
    if (value === null)
        return null;
    if (value === undefined)
        return undefined;
    const pattern = integer ? /^\d+$/ : /^\d+(?:\.\d{1,2})?$/;
    if (!pattern.test(value))
        return null;
    const parsed = Number(value);
    if (integer && !Number.isSafeInteger(parsed))
        return null;
    if (!Number.isFinite(parsed))
        return null;
    return parsed;
}
async function listPublicProducts(req, res, featured = false, searchOverride) {
    try {
        const search = searchOverride ?? readQueryString(req, "search");
        const q = readQueryString(req, "q");
        const category = readQueryString(req, "category");
        const condition = readQueryString(req, "condition");
        const location = readQueryString(req, "location");
        const sortBy = readQueryString(req, "sortBy");
        const order = readQueryString(req, "order");
        const pageValue = parseNumberQuery(req, "page", true);
        const limitValue = parseNumberQuery(req, "limit", true);
        const minPrice = parseNumberQuery(req, "minPrice", false);
        const maxPrice = parseNumberQuery(req, "maxPrice", false);
        if (search === null ||
            q === null ||
            category === null ||
            condition === null ||
            location === null ||
            sortBy === null ||
            order === null ||
            pageValue === null ||
            limitValue === null ||
            minPrice === null ||
            maxPrice === null) {
            res.status(400).json({
                success: false,
                message: "Invalid or repeated product query parameter",
            });
            return;
        }
        const searchTerm = searchOverride ?? search ?? q;
        const selectedSort = sortBy ?? "createdAt";
        const selectedOrder = (order ?? "desc").toLowerCase();
        const page = pageValue ?? 1;
        const limit = limitValue ?? 12;
        if ((searchTerm !== undefined &&
            (searchTerm.trim().length === 0 || searchTerm.length > 120)) ||
            (category !== undefined &&
                (category.length === 0 || category.length > 120)) ||
            (condition !== undefined &&
                (condition.length === 0 || condition.length > 80)) ||
            (location !== undefined &&
                (location.length === 0 || location.length > 120))) {
            res.status(400).json({
                success: false,
                message: "A product query parameter is outside its allowed length",
            });
            return;
        }
        if (!["price", "createdAt", "title", "condition", "location"].includes(selectedSort) ||
            !["asc", "desc"].includes(selectedOrder) ||
            page < 1 ||
            page > 100_000 ||
            limit < 1 ||
            limit > 100) {
            res.status(400).json({
                success: false,
                message: "Invalid sort order or pagination values",
            });
            return;
        }
        if ((minPrice !== undefined && minPrice < 0) ||
            (maxPrice !== undefined && maxPrice < 0) ||
            (minPrice !== undefined && minPrice > 1_000_000_000_000) ||
            (maxPrice !== undefined && maxPrice > 1_000_000_000_000) ||
            (minPrice !== undefined &&
                maxPrice !== undefined &&
                minPrice > maxPrice)) {
            res.status(400).json({
                success: false,
                message: "Invalid price range",
            });
            return;
        }
        const query = {
            search: searchTerm?.trim(),
            category,
            condition,
            location,
            minPrice,
            maxPrice,
            sortBy: selectedSort,
            order: selectedOrder,
            page,
            limit,
            featured,
            ...(featured ? { backfillFeatured: true } : {}),
        };
        const result = await searchPublicProducts(query);
        res.status(200).json({
            success: true,
            data: result.data.map((product) => toPublicProduct(product)),
            pagination: {
                page,
                limit,
                totalItems: result.totalItems,
                totalPages: Math.ceil(result.totalItems / limit),
            },
        });
    }
    catch {
        console.error("Public product search failed");
        res.status(500).json({
            success: false,
            message: "Could not retrieve products",
        });
    }
}
// GET SINGLE PRODUCT
export async function getProductById(req, res) {
    try {
        const id = req.params.id;
        if (typeof id !== "string" || !isValidProductId(id)) {
            res.status(400).json({
                message: "Invalid Product ID",
            });
            return;
        }
        const product = await getProductByIdFromDB(id, true);
        if (!product) {
            res.status(404).json({
                success: false,
                message: "Product not found or unavailable",
            });
            return;
        }
        res.status(200).json(toPublicProduct(product));
    }
    catch {
        res.status(500).json({
            message: "Failed to fetch product",
        });
    }
}
// UPDATE PRODUCT
export async function updateProduct(req, res) {
    try {
        const { id } = req.params;
        if (typeof id !== "string" || !isValidProductId(id)) {
            res.status(400).json({
                message: "Invalid Product ID",
            });
            return;
        }
        const body = req.body;
        if (!body ||
            typeof body !== "object" ||
            Array.isArray(body)) {
            res.status(400).json({
                message: "Valid update data is required",
            });
            return;
        }
        const serverManagedFields = [
            "sellerId",
            "buyerId",
            "approvalStatus",
            "listingStatus",
            "status",
            "isApproved",
            "isActive",
            "featured",
            "isFeatured",
        ];
        if (serverManagedFields.some((field) => field in body) ||
            ["_id", "createdAt", "updatedAt"].some((field) => field in body)) {
            res.status(400).json({
                success: false,
                message: "Listing ownership and moderation fields are server managed",
            });
            return;
        }
        if (!hasOnlyListingFields(body)) {
            res.status(400).json({
                success: false,
                message: "Listing update contains unsupported fields",
            });
            return;
        }
        const validated = validateListingInput(body, true);
        if ("error" in validated) {
            res.status(400).json({ success: false, message: validated.error });
            return;
        }
        const isAdmin = req.user?.role
            ?.split(",")
            .map((role) => role.trim())
            .includes("admin") ?? false;
        const ownerId = req.user?.sub;
        if (!isAdmin && (typeof ownerId !== "string" || !isValidProductId(ownerId))) {
            res.status(401).json({
                success: false,
                message: "A valid authenticated user is required",
            });
            return;
        }
        const updateData = {
            ...validated.data,
            updatedAt: new Date(),
            ...(!isAdmin
                ? {
                    approvalStatus: "pending",
                    listingStatus: "pending",
                    status: "pending",
                    isApproved: false,
                }
                : {}),
        };
        const result = await updateProductInDB(id, updateData, isAdmin ? undefined : ownerId);
        if (result.matchedCount === 0) {
            res.status(404).json({
                message: "Product not found",
            });
            return;
        }
        res.status(200).json({
            success: true,
            message: "Product updated successfully",
            modifiedCount: result.modifiedCount,
        });
    }
    catch {
        res.status(500).json({
            message: "Failed to update product",
        });
    }
}
// DELETE PRODUCT
export async function deleteProduct(req, res) {
    try {
        const { id } = req.params;
        if (typeof id !== "string" || !isValidProductId(id)) {
            res.status(400).json({
                message: "Invalid Product ID",
            });
            return;
        }
        const isAdmin = req.user?.role?.split(",").map((role) => role.trim()).includes("admin") ?? false;
        const result = await deleteProductFromDB(id, isAdmin ? undefined : req.user?.sub);
        if (result.deletedCount === 0) {
            if (result.hasOrders) {
                res.status(409).json({ success: false, message: "Listings with order history cannot be deleted" });
                return;
            }
            res.status(404).json({
                message: "Product not found",
            });
            return;
        }
        res.status(200).json({
            success: true,
            message: "Product deleted successfully",
        });
    }
    catch {
        res.status(500).json({
            message: "Failed to delete product",
        });
    }
}
