import mongoose, { type ClientSession } from "mongoose";
import connectDB from "./mongodb";

export async function withCatalogueTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  await connectDB();
  return mongoose.connection.transaction(work);
}
