import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";
function productCollection() {
    return getDB().collection("products");
}
export function createProductInDB(productData) {
    return productCollection().insertOne(productData);
}
export function getAllProductsFromDB() {
    return productCollection().find().sort({ createdAt: -1 }).toArray();
}
export function getProductByIdFromDB(id) {
    return productCollection().findOne({ _id: new ObjectId(id) });
}
export function updateProductInDB(id, updateData) {
    return productCollection().updateOne({ _id: new ObjectId(id) }, { $set: updateData });
}
export function deleteProductFromDB(id) {
    return productCollection().deleteOne({ _id: new ObjectId(id) });
}
