// Loads an ExecuTorch program and one method, then frees it, twice: the path of crash 1 (Module::~Module).
// Built and run by docs/PLATFORM_ISSUES.md, "ExecuTorch libraries crashed older ARM phones".
#include <cstdio>
#include <memory>
#include <executorch/extension/module/module.h>
using executorch::extension::Module;
int main(int argc, char** argv) {
  setvbuf(stdout, nullptr, _IONBF, 0);
  for (int round = 1; round <= 2; ++round) {
    auto m = std::make_unique<Module>(argv[1], Module::LoadMode::Mmap);
    printf("round %d load=%d\n", round, (int)m->load());
    auto names = m->method_names();
    if (names.ok()) for (auto& n : *names) { printf("  method %s load=%d\n", n.c_str(), (int)m->load_method(n)); break; }
    printf("round %d freeing\n", round);
    m.reset();
    printf("round %d freed OK\n", round);
  }
  return 0;
}
