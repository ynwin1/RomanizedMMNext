import mongoose, { Schema, Model, models } from "mongoose";
import type { ArtistArchive } from "../domain/artist.types";

export interface IArtist extends mongoose.Document {
    name: string;
    slug: string;
    nameMy?: string;
    aliases?: string[];
    mergedInto?: ArtistArchive;
    imageLink?: string;
    bannerLink?: string;
    biography?: string;
    biographyMy?: string;
    unknownFact?: string;
    type?: string;
    members?: [{
        name: string;
        imageLink?: string;
        slug?: string;
    }]
    origin?: string[];
    labels?: string[];
    musicGenre: string[];
    songs: number[];
    socials?: {
        facebook?: string;
        instagram?: string;
        youtube?: string;
        spotify?: string;
        appleMusic?: string;
    },
    likes: number;
    createdAt?: Date;
    updatedAt?: Date;
    updatedBy?: string;
}

const ArtistSchema: Schema<IArtist> = new Schema({
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    nameMy: { type: String },
    aliases: { type: [String], default: undefined },
    mergedInto: { type: new Schema({ artistId: { type: String, required: true }, slug: { type: String, required: true },
      mergedAt: { type: Date, required: true } }, { _id: false }), default: undefined },
    imageLink: { type: String },
    bannerLink: { type: String },
    biography: { type: String, required: false },
    biographyMy: { type: String },
    unknownFact: { type: String },
    type: { type: String },
    members: { type: [
        {
        name: { type: String, required: true },
        imageLink: { type: String, required: false },
        slug: { type: String, required: false },
        }
        ]
    },
    origin: { type: [String] },
    labels: { type: [String] },
    musicGenre: { type: [String], required: true },
    songs: { type: [Number], required: true },
    socials: {
        facebook: { type: String },
        instagram: { type: String },
        youtube: { type: String },
        spotify: { type: String },
        appleMusic: { type: String },
    },
    likes: { type: Number, default: 0 },
    updatedBy: { type: String },
}, { timestamps: true });

const Artist: Model<IArtist> = models.Artist || mongoose.model("Artist", ArtistSchema);

export default Artist;
