//go:build darwin

#import <Cocoa/Cocoa.h>
#import <PDFKit/PDFKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#include <stdlib.h>
#include <string.h>

static char *nvgo_dup_cstring(NSString *value) {
  if (!value) return NULL;
  const char *utf8 = [value UTF8String];
  if (!utf8) return NULL;
  size_t length = strlen(utf8);
  char *copy = (char *)malloc(length + 1);
  if (!copy) return NULL;
  memcpy(copy, utf8, length + 1);
  return copy;
}

static void nvgo_limit_to_pdf(NSSavePanel *panel) {
  if (@available(macOS 11.0, *)) {
    UTType *pdf = [UTType typeWithIdentifier:@"com.adobe.pdf"];
    if (pdf) [panel setAllowedContentTypes:@[ pdf ]];
  } else {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    [panel setAllowedFileTypes:@[ @"pdf" ]];
#pragma clang diagnostic pop
  }
}

static void nvgo_limit_to_project(NSSavePanel *panel) {
  if (@available(macOS 11.0, *)) {
    UTType *json = [UTType typeWithIdentifier:@"public.json"];
    if (json) [panel setAllowedContentTypes:@[ json ]];
  } else {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    [panel setAllowedFileTypes:@[ @"json" ]];
#pragma clang diagnostic pop
  }
}

static void nvgo_limit_to_image(NSOpenPanel *panel) {
  if (@available(macOS 11.0, *)) {
    NSMutableArray<UTType *> *types = [NSMutableArray array];
    UTType *png = [UTType typeWithIdentifier:@"public.png"];
    UTType *jpeg = [UTType typeWithIdentifier:@"public.jpeg"];
    if (png) [types addObject:png];
    if (jpeg) [types addObject:jpeg];
    if (types.count > 0) [panel setAllowedContentTypes:types];
  } else {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    [panel setAllowedFileTypes:@[ @"png", @"jpg", @"jpeg" ]];
#pragma clang diagnostic pop
  }
}

static void nvgo_limit_to_xlsx(NSOpenPanel *panel) {
  if (@available(macOS 11.0, *)) {
    UTType *xlsx = [UTType typeWithIdentifier:@"org.openxmlformats.spreadsheetml.sheet"];
    if (xlsx) [panel setAllowedContentTypes:@[ xlsx ]];
  } else {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    [panel setAllowedFileTypes:@[ @"xlsx" ]];
#pragma clang diagnostic pop
  }
}

int nvgo_open_pdf(const char *message, char **out_path) {
  if (out_path) *out_path = NULL;
  @autoreleasepool {
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    [panel setCanChooseFiles:YES];
    [panel setCanChooseDirectories:NO];
    [panel setAllowsMultipleSelection:NO];
    nvgo_limit_to_pdf(panel);
    if (message) [panel setMessage:[NSString stringWithUTF8String:message]];

    [NSApp activateIgnoringOtherApps:YES];
    if ([panel runModal] != NSModalResponseOK) return 0;

    NSURL *url = [[panel URLs] firstObject];
    if (!url) return 0;
    if (out_path) *out_path = nvgo_dup_cstring([url path]);
    return 1;
  }
}

int nvgo_open_image(const char *message, char **out_path) {
  if (out_path) *out_path = NULL;
  @autoreleasepool {
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    [panel setCanChooseFiles:YES];
    [panel setCanChooseDirectories:NO];
    [panel setAllowsMultipleSelection:NO];
    nvgo_limit_to_image(panel);
    if (message) [panel setMessage:[NSString stringWithUTF8String:message]];

    [NSApp activateIgnoringOtherApps:YES];
    if ([panel runModal] != NSModalResponseOK) return 0;

    NSURL *url = [[panel URLs] firstObject];
    if (!url) return 0;
    if (out_path) *out_path = nvgo_dup_cstring([url path]);
    return 1;
  }
}

int nvgo_open_xlsx(const char *message, char **out_path) {
  if (out_path) *out_path = NULL;
  @autoreleasepool {
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    [panel setCanChooseFiles:YES];
    [panel setCanChooseDirectories:NO];
    [panel setAllowsMultipleSelection:NO];
    nvgo_limit_to_xlsx(panel);
    if (message) [panel setMessage:[NSString stringWithUTF8String:message]];

    [NSApp activateIgnoringOtherApps:YES];
    if ([panel runModal] != NSModalResponseOK) return 0;

    NSURL *url = [[panel URLs] firstObject];
    if (!url) return 0;
    if (out_path) *out_path = nvgo_dup_cstring([url path]);
    return 1;
  }
}

int nvgo_open_folder(const char *message, char **out_path) {
  if (out_path) *out_path = NULL;
  @autoreleasepool {
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    [panel setCanChooseFiles:NO];
    [panel setCanChooseDirectories:YES];
    [panel setAllowsMultipleSelection:NO];
    [panel setCanCreateDirectories:YES];
    if (message) [panel setMessage:[NSString stringWithUTF8String:message]];

    [NSApp activateIgnoringOtherApps:YES];
    if ([panel runModal] != NSModalResponseOK) return 0;

    NSURL *url = [[panel URLs] firstObject];
    if (!url) return 0;
    if (out_path) *out_path = nvgo_dup_cstring([url path]);
    return 1;
  }
}

int nvgo_save_pdf(const char *message, const char *default_name, char **out_path) {
  if (out_path) *out_path = NULL;
  @autoreleasepool {
    NSSavePanel *panel = [NSSavePanel savePanel];
    nvgo_limit_to_pdf(panel);
    if (message) [panel setMessage:[NSString stringWithUTF8String:message]];
    if (default_name) {
      [panel setNameFieldStringValue:[NSString stringWithUTF8String:default_name]];
    }

    [NSApp activateIgnoringOtherApps:YES];
    if ([panel runModal] != NSModalResponseOK) return 0;

    NSURL *url = [panel URL];
    if (!url) return 0;
    if (out_path) *out_path = nvgo_dup_cstring([url path]);
    return 1;
  }
}

int nvgo_open_project(const char *message, char **out_path) {
  if (out_path) *out_path = NULL;
  @autoreleasepool {
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    [panel setCanChooseFiles:YES];
    [panel setCanChooseDirectories:NO];
    [panel setAllowsMultipleSelection:NO];
    nvgo_limit_to_project(panel);
    if (message) [panel setMessage:[NSString stringWithUTF8String:message]];

    [NSApp activateIgnoringOtherApps:YES];
    if ([panel runModal] != NSModalResponseOK) return 0;

    NSURL *url = [[panel URLs] firstObject];
    if (!url) return 0;
    if (out_path) *out_path = nvgo_dup_cstring([url path]);
    return 1;
  }
}

int nvgo_save_project(const char *message, const char *default_name, char **out_path) {
  if (out_path) *out_path = NULL;
  @autoreleasepool {
    NSSavePanel *panel = [NSSavePanel savePanel];
    nvgo_limit_to_project(panel);
    if (message) [panel setMessage:[NSString stringWithUTF8String:message]];
    if (default_name) {
      [panel setNameFieldStringValue:[NSString stringWithUTF8String:default_name]];
    }

    [NSApp activateIgnoringOtherApps:YES];
    if ([panel runModal] != NSModalResponseOK) return 0;

    NSURL *url = [panel URL];
    if (!url) return 0;
    if (out_path) *out_path = nvgo_dup_cstring([url path]);
    return 1;
  }
}

int nvgo_print_pdf(const char *path) {
  if (!path) return 0;
  @autoreleasepool {
    NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:path]];
    PDFDocument *document = [[PDFDocument alloc] initWithURL:url];
    if (!document) return 0;

    NSPrintInfo *printInfo = [NSPrintInfo sharedPrintInfo];
    NSPrintOperation *operation = [document printOperationForPrintInfo:printInfo
                                                          scalingMode:kPDFPrintPageScaleToFit
                                                             autoRotate:YES];
    if (!operation) return 0;
    [operation setShowsPrintPanel:YES];
    [operation setShowsProgressPanel:YES];

    [NSApp activateIgnoringOtherApps:YES];
    return [operation runOperation] ? 1 : 0;
  }
}
