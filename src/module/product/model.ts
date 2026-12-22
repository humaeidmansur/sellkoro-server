import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";

function productCollection() {
  return getDB().collection("products");
}

export interface ProductData {
  [key: string]: unknown;
}

export interface ProductUpdateData {
  [key: string]: unknown;
}

export function createProductInDB(productData: ProductData) {
  return productCollection().insertOne(productData);
}

export function getAllProductsFromDB() {
  return productCollection().find().sort({ createdAt: -1 }).toArray();
}

export function getProductByIdFromDB(id: string) {
  return productCollection().findOne({ _id: new ObjectId(id) });
}

export function updateProductInDB(id: string, updateData: ProductUpdateData) {
  return productCollection().updateOne(
    { _id: new ObjectId(id) },
    { $set: updateData }
  );
}

export function deleteProductFromDB(id: string) {
  return productCollection().deleteOne({ _id: new ObjectId(id) });
}