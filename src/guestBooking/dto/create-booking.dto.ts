import {
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
} from 'class-validator';

// Clients send ISO date strings, and `guests` as a number or as { adults, children, infants }.
// Typing only: no global ValidationPipe is enabled (AUDIT.md decision 10), so the service validates.
export type GuestCounts = { adults: number; children: number; infants: number };

export class CreateBookingDto {
  @IsNotEmpty()
  @IsString()
  listingId: string;

  // Ignored: the server takes the host from the listing.
  @IsOptional()
  @IsString()
  hostId?: string;

  @IsNotEmpty()
  @IsDateString()
  checkIn: string;

  @IsNotEmpty()
  @IsDateString()
  checkOut: string;

  @IsNotEmpty()
  guests: number | GuestCounts;

  @IsNotEmpty()
  @IsNumber()
  totalAmount: number;

  @IsOptional()
  @IsString()
  specialRequests?: string;
}
