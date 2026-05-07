import {
  BadRequestException,
  Controller,
  Post,
  Get,
  Put,
  Delete,
  Param,
  Body,
  UseGuards,
  Req,
  UseInterceptors,
} from '@nestjs/common';
import { HostListingsService } from './host-listing.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard'; // Assuming you have an auth guard
import { multerConfig } from '../../common/uploads/multer.config';
import { removeFiles, sniffFileOnDisk } from '../../common/uploads/image-sniff';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { CreateListingWithImagesDto } from './dto/create-listing-images.dto';
import { CreateListingDto } from './dto/create-listing.dto';
import { UpdateListingDto } from './dto/update-listing.dto';

@Controller('air-bnb/hosting')
@UseGuards(JwtAuthGuard)
export class HostListingsController {
  constructor(private readonly hostListingsService: HostListingsService) {}

  @Post('add-listing')
  async addListing(
    @Req() req: any,
    @Body() createListingDto: CreateListingDto,
  ) {
    const userId = req.user.id;
    return await this.hostListingsService.addListing(createListingDto, userId);
  }

  // @Post('add-listing-with-images')
  // @UseInterceptors(FilesInterceptor('placeImage', 5, multerConfig))

  @Post('add-listing-with-images')
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'placeImage', maxCount: 1 },
        { name: 'coverImage', maxCount: 1 },
        { name: 'additionalImages', maxCount: 5 },
      ],
      multerConfig,
    ),
  )
  async addListingWithImages(
    @Req() req: any,
    @Body() createListingDto: CreateListingWithImagesDto,
  ) {
    const userId = req.user.id;
    // Handle image paths
    const files = req.files ?? {};
    const placeImage = files['placeImage']?.[0];
    const coverImage = files['coverImage']?.[0];
    const allFiles = Object.values(
      files as Record<string, { path: string; mimetype: string }[]>,
    ).flat();
    const discard = () =>
      removeFiles(allFiles.map((file) => file.path)).catch(() => undefined);
    if (!placeImage || !coverImage) {
      await discard();
      throw new BadRequestException(
        !placeImage ? 'Place image is required.' : 'Cover image is required.',
      );
    }
    let sniffed: boolean[];
    try {
      sniffed = await Promise.all(
        allFiles.map((file) => sniffFileOnDisk(file.path, file.mimetype)),
      );
    } catch {
      await discard();
      throw new BadRequestException('Uploaded file could not be read.');
    }
    if (!sniffed.every(Boolean)) {
      await discard();
      throw new BadRequestException('Uploaded file is not a valid image.');
    }
    const images = {
      placePicture: `${process.env.SERVER_URL}listing-images/${placeImage.filename}`,
      coverPicture: `${process.env.SERVER_URL}listing-images/${coverImage.filename}`,
      additionalPictures: (files['additionalImages'] ?? []).map(
        (file) => `${process.env.SERVER_URL}listing-images/${file.filename}`,
      ),
    };

    /*const images = {
      placePicture: req.files['placeImage'][0].path,
      coverPicture: req.files['coverImage'][0].path,
      additionalPictures: req.files['additionalImages'].map(file => file.path),
    };*/
    const updatedDto = { ...createListingDto, images };
    try {
      return await this.hostListingsService.addListing(updatedDto, userId);
    } catch (error) {
      // Any failure (forbidden host, rolled-back write) leaves the stored images unreferenced.
      await discard();
      throw error;
    }
  }

  @Get('hosted-listings')
  async getHostedListings(@Req() req: any) {
    const userId = req.user.id;
    return await this.hostListingsService.getHostedListings(userId);
  }

  @Put('update-listing/:id')
  async updateListing(
    @Param('id') id: string,
    @Body() updateData: UpdateListingDto,
    @Req() req: any,
  ) {
    return await this.hostListingsService.updateListing(
      id,
      updateData,
      req.user.id,
    );
  }

  @Delete('delete-listing/:listingId')
  async deleteListing(@Param('listingId') listingId: string, @Req() req: any) {
    const userId = req.user.id;
    return await this.hostListingsService.deleteListing(listingId, userId);
  }
}
