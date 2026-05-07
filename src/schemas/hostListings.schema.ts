import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Schema as MongooseSchema } from 'mongoose';

@Schema()
export class HostListing extends Document {
  @Prop({ type: [String], default: [] })
  listings: string[];

  // Unique: one HostListings row per host. Run scripts/check-host-listing-duplicates.js before deploying.
  @Prop({
    type: MongooseSchema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  })
  hostID: MongooseSchema.Types.ObjectId;
}

export const HostListingSchema = SchemaFactory.createForClass(HostListing);
