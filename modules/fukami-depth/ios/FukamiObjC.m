#import "FukamiObjC.h"

@implementation FukamiObjC

+ (BOOL)tryBlock:(NS_NOESCAPE void (^)(void))block error:(NSError *_Nullable *_Nullable)error {
  @try {
    block();
    return YES;
  } @catch (NSException *exception) {
    if (error) {
      NSString *reason = exception.reason ?: exception.name;
      *error = [NSError errorWithDomain:@"fukami.objc-exception"
                                   code:1
                               userInfo:@{NSLocalizedDescriptionKey: reason}];
    }
    return NO;
  }
}

@end
