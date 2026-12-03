#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/**
 Objective-C の例外（NSException）を受け止めて、NSError にして返す。
 AVFoundation は、組み合わせられない撮影の設定を渡すと例外を投げてアプリを止める。Swift の do/catch では受け止められないため、ここを通す。
 */
@interface FukamiObjC : NSObject

+ (BOOL)tryBlock:(NS_NOESCAPE void (^)(void))block
               error:(NSError *_Nullable *_Nullable)error NS_SWIFT_NAME(tryBlock(_:));

@end

NS_ASSUME_NONNULL_END
