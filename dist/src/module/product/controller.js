import { createProductInDB, getAllProductsFromDB, getProductByIdFromDB, updateProductInDB, deleteProductFromDB, } from "./model.js";
// Validate MongoDB ObjectId
function isValidProductId(id) {
    return /^[0-9a-fA-F]{24}$/.test(id);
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
        const productData = {
            ...body,
            createdAt: new Date(),
        };
        const result = await createProductInDB(productData);
        res.status(201).json({
            success: true,
            message: "Product created successfully",
            insertedId: result.insertedId,
        });
    }
    catch (error) {
        res.status(500).json({
            message: "Failed to create product",
            error: error instanceof Error ? error.message : String(error),
        });
    }
}
// GET ALL PRODUCTS
export async function getAllProducts(req, res) {
    try {
        const products = await getAllProductsFromDB();
        res.status(200).json(products);
    }
    catch (error) {
        res.status(500).json({
            message: "Failed to fetch products",
            error: error instanceof Error ? error.message : String(error),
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
        const product = await getProductByIdFromDB(id);
        if (!product) {
            res.status(404).json({
                message: "Product not found",
            });
            return;
        }
        res.status(200).json(product);
    }
    catch (error) {
        res.status(500).json({
            message: "Failed to fetch product",
            error: error instanceof Error ? error.message : String(error),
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
        const { _id, createdAt, updatedAt, ...updateData } = body;
        if (Object.keys(updateData).length === 0) {
            res.status(400).json({
                message: "At least one field is required to update",
            });
            return;
        }
        updateData.updatedAt = new Date();
        const result = await updateProductInDB(id, updateData);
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
    catch (error) {
        res.status(500).json({
            message: "Failed to update product",
            error: error instanceof Error ? error.message : String(error),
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
        const result = await deleteProductFromDB(id);
        if (result.deletedCount === 0) {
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
    catch (error) {
        res.status(500).json({
            message: "Failed to delete product",
            error: error instanceof Error ? error.message : String(error),
        });
    }
}
