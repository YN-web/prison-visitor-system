import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Length,
  MinLength,
  Matches,
} from 'class-validator';

export class SignupDto {
  @IsString()
  @IsNotEmpty()
  fullName: string;

  @IsString()
  @Length(16, 16)
  nationalId: string;

  @IsString()
  @Length(10, 10)
  phoneNumber: string;

  @IsEmail()
  email: string;

@IsString()
@MinLength(8)
@Matches(
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]+$/,
  {
    message:
      'Password must contain uppercase, lowercase, number, and special character',
  },
)
password: string;
}