import {
  Body,
  Controller,
  HttpException,
  HttpStatus,
  Ip,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { RegisterDto, LoginDto } from './dto/auth.dto';
import { LoginThrottle, loginThrottleKey } from './login-throttle';

@Controller('air-bnb/auth')
export class AuthController {
  private readonly loginThrottle = new LoginThrottle();

  constructor(private readonly authService: AuthService) {}

  @Post('register')
  async register(@Body() registerDto: RegisterDto) {
    return this.authService.register(registerDto);
  }

  @Post('login')
  async login(@Body() loginDto: LoginDto, @Ip() ip: string) {
    // Same 429 for known and unknown emails, so the response does not reveal which accounts exist.
    const key = loginThrottleKey(loginDto?.email, ip);
    if (!this.loginThrottle.check(key)) {
      throw new HttpException(
        'Too many login attempts. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    try {
      const result = await this.authService.login(loginDto);
      this.loginThrottle.reset(key);
      return result;
    } catch (err) {
      if (err instanceof UnauthorizedException)
        this.loginThrottle.recordFailure(key);
      throw err;
    }
  }
}
